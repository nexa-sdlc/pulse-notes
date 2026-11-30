# HTTP API

JSON in and out. A note:

```json
{ "id": "uuid", "title": "string", "body": "string", "done": false,
  "createdAt": "2026-11-30T10:00:00.000Z", "updatedAt": "2026-11-30T10:00:00.000Z" }
```

| Method and path | Body | Success | Errors |
|---|---|---|---|
| `GET /health` | | 200 `{ "status": "ok", "version": "0.1.0", "commit": "<APP_COMMIT>" }` | |
| `GET /api/notes` | | 200, every note, oldest first | |
| `POST /api/notes` | `{ "title": 1–120 chars (trimmed), "body"?: ≤ 2000 chars }` | 201, the note (`done: false`) | 400 `invalid_request` |
| `PATCH /api/notes/:id` | any of `title`, `body`, `done` (at least one) | 200, the updated note | 400 `invalid_request`, 404 `not_found` |
| `DELETE /api/notes/:id` | | 204 | 404 `not_found` |

Errors are JSON:

- `400 { "error": "invalid_request", "issues": [ ...zod issues ] }`: the body failed validation. A body that is not valid
  JSON is also a 400.
- `404 { "error": "not_found" }`: an unknown id, an id that is not a UUID, or an unknown route.
- `500 { "error": "internal_error" }`: anything unexpected; details are not sent to the client.
