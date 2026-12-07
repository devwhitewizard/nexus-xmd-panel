# Architecture

## Provider Separation

1. **BWM XMD (`bwm-xmd`)**: Legacy reseller API for BWM templates and panels.
2. **Pterodactyl (`pterodactyl`)**: Panel server provisioning via `panel_connections`, `panel_resources`, and `server_packages`. Cannot execute arbitrary uploaded custom bot ZIPs until a dedicated egg, startup command, file transfer flow, and isolation rules are verified.
3. **NyxTechs (`nyxtechs`)**: Supports `bot-templates` (`botTemplateId`) and `boost` services. Does **not** document arbitrary source-code upload or execution.
4. **Custom Bot Hosting (`custom-bots`)**: Separate catalogue (`custom_bots`), immutable source archives (`custom_bot_versions`), deployment records (`custom_bot_deployments`), and `CustomBotRuntimeAdapter` (`src/services/customBots/runtimeAdapter.js`).

## Data Flow

```text
Admin -> POST /api/custom-bots/admin -> custom_bots (draft)
Admin -> POST /api/custom-bots/admin/:botId/versions -> zipValidator -> privateStorage -> custom_bot_versions
Admin -> POST /api/custom-bots/admin/:botId/publish -> custom_bots (published)
Customer -> GET /api/custom-bots -> published & available bots only
Customer -> POST /api/custom-bots/:botId/deploy -> runtimeAdapter.isAvailable() check -> 503 if disabled
```

