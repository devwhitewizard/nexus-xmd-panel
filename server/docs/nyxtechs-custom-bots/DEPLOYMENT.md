# Deployment & Operations

## Environment Variables

```env
CUSTOM_BOT_STORAGE_DIR=
CUSTOM_BOT_MAX_UPLOAD_BYTES=10485760
CUSTOM_BOT_MAX_UNCOMPRESSED_BYTES=52428800
CUSTOM_BOT_MAX_FILES=500
CUSTOM_BOT_RUNTIME_ENABLED=false
CUSTOM_BOT_RUNTIME_KEY=disabled

NYXTECHS_ENABLED=false
NYXTECHS_CUSTOMER_PURCHASES_ENABLED=false
NYXTECHS_BASE_URL=https://hosting.nyxtechs.net/api/v1
NYXTECHS_API_KEY=
```

## Database Migration

Run `npm run db:init` inside `server/` to apply `src/db/schema.sql` idempotently.

## Operational Checklist Before Enabling Customer Purchases

1. Configure `NYXTECHS_API_KEY` and set `NYXTECHS_ENABLED=true`.
2. Configure explicit exchange rates via `PUT /api/reseller/admin/exchange-rates` (e.g. `TX -> KES`).
3. Create and verify reseller template and boost catalogue entries.
4. For custom-code bots: deploy and verify an isolated `CustomBotRuntimeAdapter` before setting `CUSTOM_BOT_RUNTIME_ENABLED=true`.

