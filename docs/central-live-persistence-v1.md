# Wrenque V1 central live persistence preparation

## Scope and release status

Prompt 4 adds a venue-level versioned snapshot, transaction-safe save and import RPCs, operation idempotency, active-session uniqueness, authoritative read helpers, and a backup-first export/import workflow. It does not change matchmaking algorithms or switch the existing UI/store from localStorage. Prompt 5 added session-bound controller acquisition and fencing, but operational UI write-through and database concurrency verification are still pending.

Regular writes remain disabled by default. The application save action requires `NEXT_PUBLIC_WRENQUE_SERVER_PERSISTENCE=enabled`, `WRENQUE_SERVER_PERSISTENCE_ENABLED=true`, and `WRENQUE_CONTROLLER_ENFORCEMENT_ENABLED=true`; the database independently requires both `wrenque_release_flags.server_persistence` and `wrenque_release_flags.controller_enforcement` to be true. Both database flags are inserted as false. The save RPC also requires a verified account session, active Venue Admin membership, an unexpired lease, the exact authenticated provider session, and the current fencing generation. Do not enable these gates before database concurrency tests and operational store integration pass.

## Server data model

`venue_operational_state` holds the versioned full Wrenque AppState snapshot for a venue: player registry and skill tiers; sessions and session settings; FIFO waiting order and timestamps; queued games, live courts/matches and outcomes; history-derived ranking inputs; King & Queen teams/rotations; Lock-in Partners and mode settings. Ordered arrays and stable IDs are retained as supplied. `venue_live_sessions` remains a venue-scoped index for sessions and enforces one active or paused session per venue. The operation table records idempotency key, resulting version, operation type, payload hash, and actor.

Writes lock the venue row, validate the expected server version, validate the complete snapshot, sync session metadata, update the authoritative snapshot, append the operation record, and write an audit event in one PostgreSQL transaction. Repeated operation IDs return the original result if the actor/type/payload match. Stale versions, disabled gates, unverified sessions, missing controller ownership, duplicate active sessions, and malformed state are rejected.

## Safe localStorage migration

The operator first downloads a backup containing the original venue-scoped localStorage strings and a readable copy. The UI also allows choosing the older unscoped pre-account keys, but only as an explicit source choice with a separate confirmation that the records belong to the selected venue. The browser confirms the download, then the server stores an immutable source snapshot with a SHA-256 identity. The current server-action upload is capped at 3.5 MB to fit below the configured request-body ceiling; larger exports remain downloadable but require a separately reviewed chunked import path. Import is a separate explicit action.

If server state exists, a second confirmation is required. The merge keeps server player/session ordering first and appends new local records; records with the same UUID and identical data are deduplicated. Conflicting UUIDs, duplicate names, multiple active sessions, malformed pointers, invalid UUIDs, or invalid session structure stop the import for manual resolution. SQL rechecks the expected state version and verifies every original server/local player and session is still present before writing. Replayed imports are idempotent. The local browser records are never deleted or rewritten.

## Compatibility and limits

The migration schema is currently version 1. Local IDs that are not UUIDs are reported as ambiguous and are not rewritten automatically. Existing unscoped localStorage keys remain available in local development and are never assigned to a venue automatically. Legacy server session metadata without a full operational snapshot, or legacy server live-state/operation records, stops import for manual reconciliation. Live operation data remains browser-local while the release gate is off. No database or browser end-to-end verification is possible until the project credentials and test database are available.
