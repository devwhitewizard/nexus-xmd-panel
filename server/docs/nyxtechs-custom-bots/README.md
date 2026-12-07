# Custom Bot Hosting, Reseller Pricing & NyxTechs Integration

This directory documents the backend architecture, catalogue management, ZIP source uploads, isolated runtime adapter, reseller pricing, and billing safeguards implemented in `server/`.

## Status Summary

| Capability | Status | Notes |
| --- | --- | --- |
| Custom Bot Catalogue & Lifecycle | Implemented | Draft, published, disabled, archived states in `custom_bots` |
| ZIP Source Uploads & Versioning | Implemented | Pure-Node ZIP Central Directory validation + private disk storage + SHA-256 |
| Isolated Custom Bot Runtime | **Disabled by default** | `DisabledCustomBotRuntimeAdapter` (`503 CUSTOM_BOT_RUNTIME_UNAVAILABLE`) until isolated runtime is configured |
| Reseller Exchange Rates & Pricing | Implemented | Explicit rates in `reseller_exchange_rates` + immutable `pricing_snapshot` |
| NyxTechs Template & Boost Reseller Catalogues | Implemented | Custom names/prices; customer purchases gated by `NYXTECHS_CUSTOMER_PURCHASES_ENABLED=false` |

## Documentation Index

1. [Architecture](./ARCHITECTURE.md)
2. [Bot Catalogue](./BOT-CATALOGUE.md)
3. [Source Uploads & Versioning](./SOURCE-UPLOADS.md)
4. [Isolated Runtime & Limitations](./RUNTIME.md)
5. [Pricing & Billing](./PRICING-AND-BILLING.md)
6. [API Reference](./API-REFERENCE.md)
7. [Security](./SECURITY.md)
8. [Deployment & Operations](./DEPLOYMENT.md)
9. [Troubleshooting](./TROUBLESHOOTING.md)

