# Source Uploads & Versioning

## Upload Validation (`src/utils/zipValidator.js`)

Uploaded ZIP archives are inspected directly via their ZIP Central Directory **without extracting or executing any file**:
- Enforces `CUSTOM_BOT_MAX_UPLOAD_BYTES` (default `10485760` / 10 MB).
- Validates ZIP Local File Header (`0x04034b50`) and EOCD (`0x06054b50`) signatures.
- Rejects path traversal (`..`, leading `/`, `\`, Windows drive letters, null bytes).
- Rejects Unix symbolic links (`(externalAttrs >>> 16) & 0o170000 === 0o120000`).
- Rejects encrypted ZIP entries and unsupported compression methods.
- Rejects archive bombs (`totalEntries > CUSTOM_BOT_MAX_FILES`, `uncompressedSize > CUSTOM_BOT_MAX_UNCOMPRESSED_BYTES`, or compression ratio > 100:1 on >1 MB entries).
- Verifies the configured `entry_point` exists in the archive.
- Computes SHA-256 checksum stored in `custom_bot_versions.sha256_checksum`.

## Private Storage & Immutability

- Archives are written to `CUSTOM_BOT_STORAGE_DIR` (default `server/storage/custom-bots`, gitignored and not served by Express).
- Each upload increments `version_number` and requires a unique `version_label`.
- Published versions are never overwritten in place.

