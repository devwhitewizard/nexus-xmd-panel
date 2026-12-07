# Security

## Threat Model & Mitigations

1. **Malicious ZIP Archives**:
   - Path traversal (`..`, `/`, `\`, `C:`, `\0`), symlinks, encrypted entries, excessive file counts, and archive bombs are rejected in `src/utils/zipValidator.js` before any disk write.
   - Archives are never extracted or executed inside Express.
2. **Private Storage Isolation**:
   - Archives are written to `CUSTOM_BOT_STORAGE_DIR` (outside web root) with `resolvePrivatePath` confinement.
   - Public endpoints never return `storage_key` or source contents.
3. **Customer Ownership (IDOR Prevention)**:
   - `customBotDeployment.model.js` enforces `WHERE id = $1 AND user_id = $2` at the SQL query level.
4. **Upstream Credential & Secret Protection**:
   - `nyxtechs_api_key`, `sessionvar`, and `session_var` are redacted in `logger.js`.
   - `sessionVar` is never persisted in PostgreSQL.
5. **Financial Integrity**:
   - Row-level `FOR UPDATE` locking prevents concurrent double-spending and duplicate orders.
   - `NYXTECHS_CUSTOMER_PURCHASES_ENABLED=false` and `CUSTOM_BOT_RUNTIME_ENABLED=false` remain off until billing and isolated runtime prerequisites are satisfied.

