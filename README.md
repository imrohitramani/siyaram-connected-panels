# Siyaram Equities Connected Panels

This is the publish-ready Option B version.

## Pages

- Admin: `/admin.html`
- Client: `/client.html`

## What Is Connected

- Admin creates, edits, deletes, and updates trade signals through the backend API.
- Client reads the same backend data in read-only mode.
- Client refreshes automatically every 5 seconds.

## Admin PIN

Set an environment variable before publishing:

```bash
ADMIN_PIN=change-this-pin
```

If you do not set it, the default PIN is `1234`.

## Run Locally

```bash
npm start
```

Open:

- `http://localhost:3000/admin.html`
- `http://localhost:3000/client.html`

## Publish

Use a Node hosting service such as Render, Railway, Fly.io, or any VPS.

Recommended Render settings:

- Build command: leave blank or use `npm install`
- Start command: `npm start`
- Environment variable: `ADMIN_PIN`

Note: This version stores data in `data/signals.json` on the server. For larger production use, connect the same API to a hosted database.
