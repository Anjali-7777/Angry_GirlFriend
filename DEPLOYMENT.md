# LoveLedger deployment checklist

## Local verification

```bash
npm test
node server.js
```

The app is intentionally dependency-light for local development. For production, mount `/app/data` on persistent storage or replace the JSON store with PostgreSQL before serving multiple instances.

## Container deployment

```bash
docker build -t loveledger:local .
docker run --rm -p 3000:3000 -v loveledger-data:/app/data loveledger:local
```

Configure production secrets through the hosting provider, never in the image or repository. Put the service behind HTTPS, use a managed persistent database, configure backups, and add log/error monitoring before inviting users.

## Current limitations

- The current runtime uses a JSON persistence adapter because Python/PostgreSQL were unavailable in the development environment.
- Push notifications, email delivery, Google authentication, file storage, and an external LLM provider require production adapters and credentials.
- No live deployment has been performed from this workspace.
