# API Reference

All endpoints require `Authorization: Bearer <JWT>`. Admin endpoints require `role = 'admin'`.

## Custom Bots (`/api/custom-bots`)

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Customer/Admin | List published & available custom bots |
| `GET` | `/:botId` | Customer/Admin | Get published custom bot details |
| `POST` | `/:botId/deploy` | Customer/Admin | Deploy custom bot (`503` when runtime disabled) |
| `GET` | `/deployments` | Customer/Admin | List caller's own deployments |
| `GET` | `/deployments/:deploymentId` | Customer/Admin | Get caller's deployment |
| `POST` | `/deployments/:deploymentId/stop` | Customer/Admin | Stop caller's deployment (if runtime supports) |
| `POST` | `/deployments/:deploymentId/restart` | Customer/Admin | Restart caller's deployment (if runtime supports) |
| `GET` | `/admin` | Admin | List all custom bots (including drafts/archived) |
| `POST` | `/admin` | Admin | Create custom bot |
| `GET` | `/admin/:botId` | Admin | Get bot metadata + version history |
| `PATCH` | `/admin/:botId` | Admin | Update bot metadata/price |
| `POST` | `/admin/:botId/versions` | Admin | Upload & validate ZIP source archive |
| `GET` | `/admin/:botId/versions/:versionId` | Admin | Inspect version & storage status |
| `POST` | `/admin/:botId/publish` | Admin | Publish bot with selected version |
| `POST` | `/admin/:botId/unpublish` | Admin | Unpublish bot back to draft |
| `POST` | `/admin/:botId/availability` | Admin | Enable/disable sales |
| `POST` | `/admin/:botId/archive` | Admin | Archive bot |
| `GET` | `/admin/runtime/health` | Admin | Inspect runtime adapter health & requirements |
| `GET` | `/admin/deployments` | Admin | List all deployments |
| `GET` | `/admin/deployments/:deploymentId` | Admin | Get deployment details |
| `POST` | `/admin/deployments/:deploymentId/reconcile` | Admin | Reconcile deployment status |

## Reseller Pricing & Catalogues (`/api/reseller`)

| Method | Path | Role | Description |
| --- | --- | --- | --- |
| `GET` | `/templates` | Customer/Admin | List enabled NyxTechs reseller templates (upstream ID hidden) |
| `POST` | `/templates/:entryId/purchase` | Customer/Admin | Purchase & deploy template (`503` while `NYXTECHS_CUSTOMER_PURCHASES_ENABLED=false`) |
| `GET` | `/boost-services` | Customer/Admin | List enabled NyxTechs reseller boost services |
| `POST` | `/boost-services/:entryId/purchase` | Customer/Admin | Purchase boost service (`503` while `NYXTECHS_CUSTOMER_PURCHASES_ENABLED=false`) |
| `GET` | `/admin/exchange-rates` | Admin | List configured exchange rates |
| `PUT` | `/admin/exchange-rates` | Admin | Create/update exchange rate |
| `GET` | `/admin/templates` | Admin | List all template catalogue entries |
| `POST` | `/admin/templates` | Admin | Create template catalogue entry |
| `PATCH` | `/admin/templates/:entryId` | Admin | Update template catalogue entry |
| `GET` | `/admin/boost-services` | Admin | List all boost catalogue entries |
| `POST` | `/admin/boost-services` | Admin | Create boost catalogue entry |
| `PATCH` | `/admin/boost-services/:entryId` | Admin | Update boost catalogue entry |
| `GET` | `/admin/reports/revenue` | Admin | Revenue, wholesale cost & ledger report |

