import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';

// Define the WebhookPayload interface
export interface WebhookPayload {
  id: string;
  event: string;
  severity: 'info' | 'warning' | 'critical';
  metadata?: Record<string, any>;
}

const LOG_FILE_PATH = join(process.cwd(), 'critical_triage.log');

// Helper to read the request body safely
async function readBody(req: IncomingMessage, maxBytes = 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    let bytesRead = 0;
    req.on('data', (chunk) => {
      bytesRead += chunk.length;
      if (bytesRead > maxBytes) {
        req.destroy();
        reject(new Error('Payload too large'));
        return;
      }
      body += chunk;
    });
    req.on('end', () => {
      resolve(body);
    });
    req.on('error', (err) => {
      reject(err);
    });
  });
}

// Payload validator
function validatePayload(payload: any): string[] {
  const errors: string[] = [];
  if (!payload || typeof payload !== 'object') {
    errors.push('Payload must be a JSON object');
    return errors;
  }
  if (typeof payload.id !== 'string' || payload.id.trim() === '') {
    errors.push("Missing or invalid field 'id' (must be a non-empty string)");
  }
  if (typeof payload.event !== 'string' || payload.event.trim() === '') {
    errors.push("Missing or invalid field 'event' (must be a non-empty string)");
  }
  if (payload.severity !== 'info' && payload.severity !== 'warning' && payload.severity !== 'critical') {
    errors.push("Missing or invalid field 'severity' (must be 'info', 'warning', or 'critical')");
  }
  if (payload.metadata !== undefined && (typeof payload.metadata !== 'object' || payload.metadata === null)) {
    errors.push("Field 'metadata' must be an object if provided");
  }
  return errors;
}

// Handler logic for requests
async function handleRequest(req: IncomingMessage, res: ServerResponse) {
  // Set default JSON Content-Type
  res.setHeader('Content-Type', 'application/json');

  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'POST' && req.url === '/webhook/ingest') {
    try {
      const rawBody = await readBody(req);
      let payload: any;
      try {
        payload = JSON.parse(rawBody);
      } catch (err) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
        return;
      }

      const validationErrors = validatePayload(payload);
      if (validationErrors.length > 0) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: 'Validation failed', details: validationErrors }));
        return;
      }

      // Core Triage check: severity critical OR event contains the word 'error' (case-insensitive)
      const isCritical = payload.severity === 'critical';
      const isErrorEvent = payload.event.toLowerCase().includes('error');
      const needsTriage = isCritical || isErrorEvent;

      if (needsTriage) {
        const logEntry = JSON.stringify({
          timestamp: new Date().toISOString(),
          payload
        }) + '\n';

        // Perform asynchronous non-blocking file append
        fs.appendFile(LOG_FILE_PATH, logEntry, 'utf8').catch((err) => {
          console.error('[Triage Operator] Error writing to triage log:', err);
        });
      }

      res.writeHead(200);
      res.end(JSON.stringify({
        success: true,
        triaged: needsTriage,
        message: needsTriage ? 'Webhook received and triaged to critical log' : 'Webhook received'
      }));
    } catch (err: any) {
      console.error('[Triage Operator] Error processing request:', err);
      res.writeHead(500);
      res.end(JSON.stringify({ error: 'Internal Server Error', message: err.message }));
    }
  } else {
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Not Found' }));
  }
}

// Function to start the server
export function startServer(port: number) {
  const server = createServer(handleRequest);
  server.listen(port, () => {
    console.log(`[Triage Operator] Server running on port ${port}`);
  });
  return server;
}

// Self-contained execution test runner
async function runTests() {
  const testPort = 3001;
  const server = startServer(testPort);
  console.log(`[Test] Starting test server on port ${testPort}...`);

  // Wait a small bit for server to start listening
  await new Promise((r) => setTimeout(r, 100));

  // Let's clear the test log if it already exists
  const testLogPath = join(process.cwd(), 'critical_triage.log');
  try {
    await fs.unlink(testLogPath);
  } catch {}

  const mockPayloads = [
    {
      name: 'Low Severity (Non-Triage)',
      payload: {
        id: 'evt_001',
        event: 'user.login',
        severity: 'info',
        metadata: { ip: '127.0.0.1' }
      },
      expectedTriaged: false,
    },
    {
      name: 'Medium Severity with Error Event (Triage)',
      payload: {
        id: 'evt_002',
        event: 'database.connection_error',
        severity: 'warning',
        metadata: { db: 'postgres' }
      },
      expectedTriaged: true,
    },
    {
      name: 'Critical Severity (Triage)',
      payload: {
        id: 'evt_003',
        event: 'payment.failed',
        severity: 'critical',
        metadata: { amount: 150.00 }
      },
      expectedTriaged: true,
    },
    {
      name: 'Invalid Payload (Bad Request)',
      payload: {
        id: 'evt_004',
        severity: 'info' // missing 'event'
      },
      expectedError: true,
    }
  ];

  console.log('[Test] Sending mock payloads...');
  let passed = true;

  for (const mock of mockPayloads) {
    try {
      const response = await fetch(`http://localhost:${testPort}/webhook/ingest`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(mock.payload),
      });

      if (mock.expectedError) {
        if (response.status === 400) {
          console.log(`✓ Test passed: ${mock.name} correctly returned 400 Bad Request`);
        } else {
          console.error(`✗ Test failed: ${mock.name} expected 400, got ${response.status}`);
          passed = false;
        }
      } else {
        if (response.status === 200) {
          const result: any = await response.json();
          if (result.triaged === mock.expectedTriaged) {
            console.log(`✓ Test passed: ${mock.name} correctly returned triaged=${mock.expectedTriaged}`);
          } else {
            console.error(`✗ Test failed: ${mock.name} expected triaged=${mock.expectedTriaged}, got ${result.triaged}`);
            passed = false;
          }
        } else {
          console.error(`✗ Test failed: ${mock.name} expected 200, got ${response.status}`);
          passed = false;
        }
      }
    } catch (err: any) {
      console.error(`✗ Test failed: ${mock.name} encountered error:`, err.message);
      passed = false;
    }
  }

  // Allow some time for asynchronous log file writing
  await new Promise((r) => setTimeout(r, 100));

  // Verify critical_triage.log exists and has the 2 triaged logs
  try {
    const logContent = await fs.readFile(testLogPath, 'utf8');
    const logLines = logContent.trim().split('\n').filter(Boolean);
    if (logLines.length === 2) {
      console.log(`✓ Test passed: critical_triage.log exists and contains exactly 2 records`);
      const record1 = JSON.parse(logLines[0]);
      const record2 = JSON.parse(logLines[1]);
      if (record1.payload.id === 'evt_002' && record2.payload.id === 'evt_003') {
        console.log(`✓ Test passed: Log records match triaged payloads in the correct order`);
      } else {
        console.error(`✗ Test failed: Log content mismatch`, record1, record2);
        passed = false;
      }
    } else {
      console.error(`✗ Test failed: expected 2 log lines, got ${logLines.length}`);
      passed = false;
    }
  } catch (err: any) {
    console.error(`✗ Test failed to read critical_triage.log:`, err.message);
    passed = false;
  }

  // Clean up
  server.close((err) => {
    if (err) {
      console.error('[Test] Error closing server:', err);
    }
    console.log(`[Test] Test server shut down.`);
    if (passed) {
      console.log('\n======================================');
      console.log('🎉 ALL INTEGRATION TESTS PASSED SUCCESSFULLY! 🎉');
      console.log('======================================\n');
      process.exitCode = 0;
    } else {
      console.error('\n======================================');
      console.error('❌ SOME TESTS FAILED.');
      console.error('======================================\n');
      process.exitCode = 1;
    }
  });
}

// Entrypoint detection
const isMain = process.argv[1] && (process.argv[1].endsWith('gateway.ts') || process.argv[1].endsWith('gateway'));
if (isMain) {
  if (process.argv.includes('--test') || process.env.RUN_TESTS === 'true') {
    runTests().catch((err) => {
      console.error('Failed running tests:', err);
      process.exit(1);
    });
  } else {
    const PORT = parseInt(process.env.PORT || '3000', 10);
    startServer(PORT);
  }
}
