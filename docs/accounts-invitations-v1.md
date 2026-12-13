# Wrenque V1 accounts and invitation onboarding

## Authentication and first administrator

Supabase Auth is the identity provider; PostgreSQL holds account status and venue memberships. Public sign-up must remain disabled in Supabase Auth. There is no `/signup` page or anonymous account-creation endpoint. The `/invite` workflow can create a user only after a valid, active-venue invitation is inspected by server code. The server uses `SUPABASE_SERVICE_ROLE_KEY` only for the Auth Admin create-user operation, invitation inspection, and delivery-status recording. It is never imported by client components.

Migration 002 creates pending profile rows for Auth identities that existed before the foundation migration. This preserves those identities for later invitation acceptance; it does not activate them or grant venue access.

The first Super Admin is deliberately provisioned out of band by the project owner after creating a confirmed Auth user. Set that user's `profiles.account_status='active'` and `profiles.is_super_admin=true` through a private database-admin channel. No seed password, public elevation route, or UI role-escalation control exists. Super Admin accounts cannot be suspended through the V1 UI; this avoids accidentally locking out platform administration.

## Role and venue rules

- Super Admin operations call authenticated RPCs which verify the caller's active profile and `is_super_admin` flag. They create/activate/suspend/close venues, issue or revoke Venue Admin invitations, manage memberships, and suspend/reactivate ordinary accounts.
- Venue Admin is a venue membership. PostgreSQL limits each venue to one active primary Venue Admin. Replacing the primary requires an invitation that names the current primary; acceptance revokes the prior membership and activates the replacement in one transaction and writes audit events.
- Staff is represented as a reserved role but cannot be activated in V1 or obtain venue operational access.
- Venue suspension preserves all stored sessions and operations. Invitation acceptance and server-side `requireVenueAdmin` reject suspended venues. Any future venue operation/controller acquisition RPC must call `private.can_operate_venue(venue_id)`; no operational write/controller acquisition endpoint is activated in this phase.

## Invitation lifecycle

The server generates a 32-byte random base64url bearer token and stores only its SHA-256 hex verifier. It sends the raw token once by email. PostgreSQL sets expiry to `now() + interval '48 hours'`. Issuing/resending revokes the prior pending invitation for that venue/email before inserting a replacement. Revoke and acceptance lock the invitation row; acceptance checks pending state, exact expiry, active venue, verified Supabase email, and matching invite address before adding membership. Invitation status, profile activation, membership, reassignment, and audit writes happen in the same PostgreSQL transaction. A replay therefore fails after the first acceptance.

New invitees choose a password on the valid invitation page. Supabase Auth creates a confirmed user via its server Admin API, then the request signs into that account and calls the atomic acceptance RPC. Existing invitees authenticate with their existing credentials; Supabase's email uniqueness prevents duplicate identities. If Auth user creation succeeds but a later step fails, the account remains pending and has no venue membership; the invitee can retry using that account. Auth and PostgreSQL cannot share one distributed transaction, so this recoverable pending-account state is intentional.

Email is sent through Resend. The invitation row is persisted before delivery; a delivery failure is recorded and the administrator can resend, which invalidates the prior link. No bearer token is shown in the admin dashboard or stored in application tables.

## Required environment

Copy `.env.example` to `.env.local` only after configuring the intended Supabase project and verified email sender:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server only)
- `RESEND_API_KEY` (server only)
- `INVITATION_FROM_EMAIL`
- `APP_BASE_URL` (HTTPS outside localhost)

Keep Supabase Auth public sign-up disabled. Apply migrations in order, then run `supabase test db`. The current environment has no Supabase project credentials or PostgreSQL/Supabase CLI, so database integration, email delivery, and live account flows remain unverified. Never enable deployment until these are configured and integration tests pass.

## Data compatibility

These migrations add server-backed account and venue tables; they do not import, rewrite, or delete Wrenque's existing localStorage sessions. The local Wrenque interface remains unchanged. A localStorage import/cutover is a separate, explicitly reviewed phase.
# Prompt 3 authentication and recovery setup

The application authentication routes require the Supabase project from Prompt 1/2 plus an HTTPS deployment and server-side email delivery. Configure these values in the server environment (never commit their values):

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server only; only invitation provisioning uses it)
- `RESEND_API_KEY` and `INVITATION_FROM_EMAIL` (verified sender; used for invitations and device codes)
- `APP_BASE_URL` (canonical HTTPS origin)
- `LOGIN_CODE_PEPPER` (at least 32 random bytes; server only)

In Supabase Auth, disable public signups, require email confirmation, set the minimum password length to 15, and enable leaked-password protection where the project plan supports it. Supabase Auth currently caps passwords at 72 bytes because it uses bcrypt; the forms accept at least 64 ASCII characters and clearly reject inputs over that provider limit. Use custom SMTP for account recovery and configure the provider's email OTP/recovery-link expiry to 30 minutes; Supabase uses this setting for recovery links. The Wrenque new-device numeric code is separately issued by the app, expires in 10 minutes, and is limited to five attempts. The database additionally limits issuance to three challenges per 15 minutes and ten per 24 hours.

Set `APP_BASE_URL` to the exact public HTTPS origin. For local development, `http://localhost` is accepted by the code, but provider redirect allow-lists and local email delivery must also be configured. Production cookies are Secure, HttpOnly, SameSite=Lax, and path `/`. The venue-scoping cookie is intentionally readable by the browser only to partition its localStorage keys; it never grants authorization. Server routes use the separate HttpOnly venue cookie and verify the active membership against PostgreSQL.

Wrenque operations still use browser localStorage. Once a venue is selected, keys are namespaced by venue ID; selecting a different venue keeps its state separate. This is a safety boundary for browser data, not server persistence or a cross-device sync solution. Existing unscoped localStorage keys remain untouched. Prompt 4 adds a backup-first, explicitly confirmed import workflow and versioned PostgreSQL snapshot tables. Routine server-backed UI reads/writes remain release-gated until Prompt 5 controller enforcement and integration tests.
