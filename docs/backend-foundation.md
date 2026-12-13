# Wrenque V1 backend foundation

## Current state and activation boundary

The current Wrenque dashboard remains a browser-local application. The store in
`app/wrenque/lib/store.ts` reads and writes `wq.players`, `wq.sessions`, and
`wq.activeSessionId` in `localStorage`. This foundation does not alter those
keys, UI routes, or matchmaking workflows. Prompt 1 adds the server-side
Supabase Auth/PostgreSQL base; Prompt 2 adds invite-only login, administration,
and account onboarding without activating server-backed live operations.

There is no public signup or server-backed live-session API. The backend is not
active merely because environment variables are present. Do not enable account
administration until migrations and database integration tests have run against
a configured Supabase/PostgreSQL instance. Keep public signup disabled.

## Architecture

- **PostgreSQL:** Supabase-managed PostgreSQL is the durable store. SQL schema
  and RLS are versioned in `supabase/migrations/`.
- **Authentication and sessions:** Supabase Auth is the identity and session
  authority. Next server code verifies the user through `auth.getUser()`; it
  never treats client-supplied IDs, user metadata, or an unverified session
  cookie as proof of identity.
- **SSR client:** `@supabase/ssr` creates a fresh cookie-backed client per
  request. `@supabase/supabase-js` is the provider SDK. The current upstream SSR
  package is version-pinned by the lockfile and should be upgraded deliberately.
- **Authorization:** `requireVenueAdmin(venueId)` requires an active account
  plus an active `venue_admin` membership whose `user_id` and `venue_id` both
  match. PostgreSQL RLS independently applies that same rule to venue-owned
  reads. A venue ID selects a tenant; it never grants access by itself.
- **Writes:** authenticated clients have no direct table writes. Prompt 2 adds
  actor-authorized RPCs for platform administration and invitation acceptance,
  plus a server-only Auth Admin client for invite-gated account creation.
  Service-role credentials remain server-only and do not replace actor checks.

Supabase's official Next SSR guidance recommends request-scoped server clients
with cookies and verified auth claims, and explicitly warns against trusting
`getSession()` in server code. Its RLS guidance recommends handling grants and
policies together and testing both allow and deny cases. See the [Supabase SSR
client guide](https://supabase.com/docs/guides/auth/server-side/creating-a-client)
and [Postgres RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Entities in migration `202611160001`

- `profiles`: Auth user, account status, and a default-false Super Admin flag.
  An Auth-created user starts `pending`; creating an Auth user never activates
  it or grants Super Admin.
- `venues`, `venue_memberships`: venue lifecycle and multi-venue memberships.
  The partial unique index permits at most one active primary `venue_admin` per
  venue. `staff` is reserved and cannot be activated in V1.
- `venue_invitations`: stores a SHA-256 token hash, never a bearer token. Prompt
  2 adds 48-hour issuance, resend/revoke, one-use acceptance, and delivery state.
- `account_recovery_events`: audit reference to provider recovery events.
  Passwords, OTPs, and recovery tokens remain owned by Supabase Auth.
- `trusted_devices`, `user_sessions`: device-key hashes and opaque provider
  session UUIDs only; no auth tokens are copied into application tables.
- `venue_controller_ownership`: one controller owner per venue with a monotonic
  generation number for stale-controller fencing.
- `venue_live_sessions`, `venue_live_state`, `venue_live_operations`: versioned
  current snapshot plus an idempotent append-only operation stream.
- `security_audit_events`: actor/venue event records. Venue events are visible
  only to an active Venue Admin of that venue.
- `local_migration_batches`: immutable source snapshot, schema version,
  SHA-256 fingerprint, validation report, target, and import status.

The profile trigger uses only Auth's user ID and display-name text. It ignores
user metadata for status and privilege decisions. No policy allows a user to
change `account_status` or `is_super_admin`.

## Super Admin and signup controls

No public signup page or anonymous registration endpoint exists. Disable public
signups in Supabase Auth as well. New profiles remain pending until a verified
invite is accepted. The first Super Admin must be provisioned manually by the
project owner using a verified user UUID and a private database-admin channel
after the profile exists. There is no seed credential, automatic elevation, or
browser-accessible promotion path.

`is_super_admin` grants platform administration reads/actions, but does not
bypass venue live-data RLS. Even platform administrators need active Venue Admin
membership for operational venue records. The Supabase service-role secret is
used only in server-only invite code and never belongs in a publishable key,
browser bundle, or source control.

## Recoverable localStorage migration design

The existing browser data is untouched. A future explicit export/import flow
should:

1. Read the three current keys and create a versioned
   `wrenque-localstorage-v1` snapshot without deleting or rewriting them.
2. Show the organizer a preview and require an authenticated, active Venue
   Admin to choose the target venue/session. Never infer tenant ownership from
   the browser data.
3. Validate structure, references, duplicate IDs, and supported versions on
   the server. Store the exact source snapshot and SHA-256 fingerprint in
   `local_migration_batches` before importing anything.
4. Make imports idempotent by `(user_id, source_format, source_sha256)`. Append
   or create a new server session; never overwrite a live server session or
   browser storage. Record validation/import status so failed work can be
   retried from the retained source snapshot.
5. Keep the browser copy until a separately approved cutover and successful
   reconciliation. No migration code is enabled in this phase.

## Configuration and deployment

Copy `.env.example` to `.env.local` only after Supabase and email delivery are
configured. See `accounts-invitations-v1.md` for the complete variable list.

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server only)
- `RESEND_API_KEY`, `INVITATION_FROM_EMAIL`, and `APP_BASE_URL`

These are read only by server modules. The project currently has no configured
Supabase/email credentials, Supabase CLI, PostgreSQL client, Docker runtime, or
`.vercel` project link. The Git remote is the personal Wrenque repo; this work
does not push or deploy. Node.js 22 or newer is required by the locked Supabase
client package versions.

Apply migrations with the Supabase CLI only after connecting to a new/approved
backend and reviewing its target. Run `supabase test db` before allowing the
application to use tenant records. Live-operation transaction semantics and
localStorage import/cutover remain deferred.

## Validation

- `npm run test:venue-authorization`: verifies the server-side membership rule
  denies cross-venue, other-user, inactive, and Staff access.
- `supabase/tests/tenant_isolation.test.sql`: pgTAP test proving an account with
  Venue A membership sees Venue A live sessions/operations but no Venue B rows,
  and has no direct INSERT privilege. It requires a configured Supabase/Postgres
  database and Supabase CLI; it was not run locally because none is installed or
  configured.
- `supabase/tests/invitation_onboarding.test.sql`: pgTAP coverage for 48-hour
  expiry, valid/replayed/mismatched/revoked/resend links, account uniqueness,
  multiple venue memberships, primary-admin reassignment, suspended venues,
  platform-only administration, and Staff remaining inactive. It also requires
  a configured Supabase/Postgres database and has not been run locally.
- `npm run typecheck`, `npm run lint`, and production build are required before
  deployment. Existing Wrenque acceptance suites should also be run to ensure
  the unchanged localStorage application remains intact.
