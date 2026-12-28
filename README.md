# Webhook Triage Operator

A small, fast, headless webhook intake service in TypeScript. It runs on Node's built-in HTTP server with **zero external dependencies**, answers at once, and writes critical events to a log for triage.

> [!NOTE]
> This is an early-stage project. It was built with AI assistance and has been tested by a small group of people. Review the code before you rely on it in production.

## What it does

- **One file:** the whole service is in [`gateway.ts`](./gateway.ts).
- **Zero dependencies:** uses only `node:http` and `node:fs`.
- **Runs TypeScript directly:** uses Node's native type stripping, so there is no build step.
- **Fast response:** payloads that need triage are written to the log in the background. The HTTP response does not wait for the log write.
- **CORS enabled** for browser clients.

## Payload shape

```typescript
interface WebhookPayload {
  id: string;
  event: string;
  severity: 'info' | 'warning' | 'critical';
  metadata?: Record<string, any>;
}
```

## Run it

Needs Node 22 or later. The server listens on port `3000` by default (set `PORT` to change it).

```bash
node --experimental-strip-types gateway.ts
```

## Endpoints

### `POST /webhook/ingest`

Accepts a JSON payload in the shape above.

- `200 OK` with `{ "success": true, "triaged": boolean, "message": string }`.
- A payload is **triaged** when `severity === 'critical'` or when `event` contains `error` (any case. Triaged payloads are appended to `critical_triage.log`.)
- `400 Bad Request` when the JSON is malformed or fails validation.
- `404 Not Found` for any other route or method.

Example:

```bash
curl -X POST http://localhost:3000/webhook/ingest \
  -H 'Content-Type: application/json' \
  -d '{"id":"evt_1","event":"payment.error","severity":"critical"}'
```

## Tests

The file contains its own integration tests. They start a mock server on port `3001`, send low, medium, critical and invalid payloads, check the responses, and check the contents of `critical_triage.log` before they stop.

```bash
node --experimental-strip-types gateway.ts --test
```

## License

MIT — see [LICENSE](./LICENSE).
