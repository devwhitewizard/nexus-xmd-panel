# Bot Catalogue Management

## States

`custom_bots.status` supports:
- `draft`: Visible to admins only. Cannot be purchased by customers.
- `published`: Visible to customers when `is_available = TRUE` and `current_version_id IS NOT NULL`.
- `disabled`: Temporarily hidden from customer sales.
- `archived`: Permanently retired; new source uploads and publishing are blocked.

## Admin Operations

- Create bot (`POST /api/custom-bots/admin`)
- List all bots including drafts (`GET /api/custom-bots/admin`)
- Inspect bot and version history (`GET /api/custom-bots/admin/:botId`)
- Edit metadata, resource minimums, and price (`PATCH /api/custom-bots/admin/:botId`)
- Publish a specific version (`POST /api/custom-bots/admin/:botId/publish`)
- Unpublish back to draft (`POST /api/custom-bots/admin/:botId/unpublish`)
- Enable/disable sales (`POST /api/custom-bots/admin/:botId/availability`)
- Archive (`POST /api/custom-bots/admin/:botId/archive`)

## Customer Visibility

`GET /api/custom-bots` and `GET /api/custom-bots/:botId` strictly query `status = 'published' AND is_available = TRUE AND current_version_id IS NOT NULL` and strip `internal_cost_estimate`, `created_by`, and `storage_key`.

