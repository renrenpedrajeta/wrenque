# Wrenque V1 exclusive venue-device control

## Release status

Prompt 5 adds the database lease/fencing design, a session-bound control screen, and a heartbeat guard. Both `WRENQUE_CONTROLLER_ENFORCEMENT_ENABLED` and `WRENQUE_SERVER_PERSISTENCE_ENABLED` default to false, and both database flags default to false. Do not enable either path until the database migrations and two-device integration checks pass. In particular, the existing matchmaking store still mutates localStorage; this implementation does not yet make every existing UI mutation a server transaction.

## Controller protocol

`venue_controller_ownership` is bound to the authenticated provider session ID and a monotonically increasing generation. The venue row serializes acquisition and operational writes. Acquisition from a different session returns `takeover_confirmation_required` until the admin explicitly confirms. A same-session reload resumes the current lease. The client renews every 15 seconds for a 45-second lease; a rejected renewal replaces the screen with a blocking Control Transferred view. Server writes validate the current user session, membership, provider session, generation, lease, and both release flags inside the transaction. Stale idempotency retries are checked against controller authority before their prior operation result is returned.

Password/session revocation is rechecked and locked within the write transaction. This prevents requests arriving after revocation from committing. A transaction that already acquired the lock is serialized before the revocation transaction.

## Recovery and offline behavior

No new live session is created by control acquisition. It only opens the existing venue context. This relies on Prompt 4's authoritative snapshot being available; because existing UI hydration/write-through has not been integrated, localStorage still drives the current app while the release gate is off. There is no offline operation replay mechanism in the current app. Do not add one without storing actions under the controller generation and requiring explicit review after control changes.

## Pikol Score and unresolved results

Pikol Score remains a UI-only QR preview. The repository has no working QR protocol, authenticated umpire connection table, or incoming outcome-notification endpoint to revoke or test. This change does not invent a network contract or expose venue APIs to Pikol Score. The current store prevents ending a session with live matches or queued games, and the snapshot RPC checks the same conditions. Pending umpire results cannot be represented or held for review until the agreed connection/result protocol exists.

## Verification still required

The SQL acceptance file checks schema and fencing guards but requires pgTAP and a configured test database. Required manual/integration checks include simultaneous takeovers, old-session writes after transfer, crash/reload, membership/password revocation, network loss, restoration from the server snapshot, session closure with pending umpire outcomes, and Pikol connection invalidation. Keep the flags off until these checks run against a disposable database and two separate authenticated browser sessions.
