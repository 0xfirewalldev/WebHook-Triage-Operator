# Webhook Triage Operator

> [!NOTE]
> This project was vibe-coded using AI and has been tested and verified by a select number of people.

A lightweight, high-performance, and headless microservice built in TypeScript using Node.js's native HTTP server and TypeScript support (Node 22+). It operates with **zero external dependencies** and runs with minimal compute overhead.

## Architecture & Design

- **Single File implementation**: Everything resides in [gateway.ts](file:///C:/Users/personal/Documents/WebHookTriageOperator/gateway.ts).
- **Zero Dependencies**: Uses native `node:http` and `node:fs` modules.
- **Direct TypeScript Execution**: Leverages Node's native type stripping (`--experimental-strip-types`), bypassing compilers and transpilation steps.
- **Non-blocking Triage**: Payloads requiring triage are appended to the log asynchronously without delaying the HTTP response.
- **CORS Enabled**: Out of the box support for cross-origin integration.

## Interfaces

```typescript
interface WebhookPayload {
  id: string;
  event: string;
  severity: 'info' | 'warning' | 'critical';
  metadata?: Record<string, any>;
}
```

## Running the Server

Start the high-performance HTTP server on the default port `3000` (or set the `PORT` environment variable):

```bash
node --experimental-strip-types gateway.ts
```

### Endpoints

- **`POST /webhook/ingest`**: Ingest and triage webhooks.
  - Returns `200 OK` with JSON payload `{ success: true, triaged: boolean, message: string }`.
  - Triages payloads where `severity === 'critical'` or the `event` contains `'error'` (case-insensitive) to `critical_triage.log`.
  - Returns `400 Bad Request` if JSON is malformed or properties fail runtime validation.
  - Returns `404 Not Found` for other routes/methods.

## Running the Tests

The gateway includes a self-contained integration test suite using standard `fetch()` which spins up a mock server on port `3001`, sends low/medium/critical/invalid payloads, validates responses, and asserts the content of `critical_triage.log` before shutting down cleanly.

Run the test suite:

```bash
node --experimental-strip-types gateway.ts --test
```
