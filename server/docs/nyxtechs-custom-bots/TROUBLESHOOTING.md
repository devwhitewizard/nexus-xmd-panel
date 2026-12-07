# Troubleshooting

## `503 CUSTOM_BOT_RUNTIME_UNAVAILABLE`
- **Cause:** `CUSTOM_BOT_RUNTIME_ENABLED=false` (default) or active adapter is `DisabledCustomBotRuntimeAdapter`.
- **Action:** Expected until an isolated runtime is configured. No wallet charge occurs.

## `503 EXCHANGE_RATE_NOT_CONFIGURED`
- **Cause:** No active row in `reseller_exchange_rates` for the requested currency pair (e.g., `TX -> KES`).
- **Action:** Configure the rate via `PUT /api/reseller/admin/exchange-rates`.

## `503 NYXTECHS_BILLING_POLICY_REQUIRED`
- **Cause:** `NYXTECHS_CUSTOMER_PURCHASES_ENABLED=false`.
- **Action:** Expected until TX conversion rates and billing policy are approved.

## Uncertain Deployment or Upstream Outcomes
- **Cause:** Network timeout or 5xx on a mutating/paid call (`isUncertain = true`).
- **Action:** Do not blindly retry or auto-refund. Inspect `GET /api/custom-bots/admin/deployments/:deploymentId` or `POST /api/custom-bots/admin/deployments/:deploymentId/reconcile` (when supported by runtime), or `POST /api/nyxtechs/admin/orders/:orderId/reconcile`.

