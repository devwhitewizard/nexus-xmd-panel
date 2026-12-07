# Nexus XMD Panel — Frontend (`client/`)

Next.js (App Router, TypeScript, Tailwind CSS) frontend for the Nexus XMD Reseller Platform.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env.local`:
   ```env
   NEXT_PUBLIC_API_BASE_URL=http://localhost:5000/api
   NEXT_PUBLIC_APP_NAME=Nexus XMD Panel
   ```
   *(Never place BWM API keys, Pterodactyl keys, or database credentials in frontend env vars.)*
3. Run development server:
   ```bash
   npm run dev
   ```
4. Verify TypeScript & production build:
   ```bash
   npx tsc --noEmit
   npm run lint
   npm run build
   ```

## Customer Screens & Backend API Integrations

- **`/login`, `/register`** — `POST /api/auth/login`, `POST /api/auth/register`, `GET /api/auth/me`
- **`/` (Customer Dashboard)** — `GET /api/auth/me`, `GET /api/bots`, `GET /api/panels/servers`, `GET /api/orders`
- **`/bots`, `/bots/deploy`, `/bots/[id]`** — All 14 `/api/bots/*` endpoints (live templates, live pricing, deploy, recover, start/stop/restart, extend, logs, env vars, recovery delete)
- **`/packages`** — `GET /api/panels/packages` (enabled & available packages with resource specs)
- **`/orders`** — `GET /api/orders`, `GET /api/panels/orders/:orderId/provisioning-status`, `POST /api/panels/orders/:orderId/provision`
- **`/servers`, `/servers/[id]`** — `GET /api/panels/servers`, `GET /api/panels/servers/:id`, `POST /api/panels/servers/:id/power/start|stop|restart`, `GET /api/panels/servers/:id/resources` (capability-gated; unsupported BWM operations are clearly marked unavailable)
- **`/panels`** — Direct BWM XMD panel plans & provisioning (`GET /api/panels/plans`, `GET /api/panels`, `POST /api/panels/provision`)
- **`/currency`** — `GET /api/currency/rates`, `POST /api/currency/convert`
- **`/account`** — Customer profile, `wallet_balance`, `GET /api/orders`, `GET /api/transactions`
