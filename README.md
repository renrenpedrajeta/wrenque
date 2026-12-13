# Wrenque Personal

Wrenque manages pickleball venues, player check-in, waiting players, scheduled doubles games, live courts, match results and rankings. Organizers can use skill filters, Winners vs. Losers, Social Mixer, Lock-in Partners and fixed-team Round Robin tournaments. The repository includes the retained King & Queen implementation and the unfinished PikolScore integration.

## Local development

Use Node.js 24 LTS, npm and Git. The application uses Next.js 16, React 19, TypeScript and PostgreSQL through Supabase. Docker with a running engine is required for the local database. Run commands from the repository root.

1. Install the locked dependencies with `npm ci`.
2. For a browser-local Open Play development session, run `npm run dev -- --port 3002` with the backend environment variables unset and open [the local dashboard](http://localhost:3002/wrenque). Use a separate browser profile for disposable data.
3. To develop with authentication, run `npx supabase start` against your own local Docker installation. The CLI initializes the local stack and applies the ordered SQL migrations in `supabase/migrations`. Run `npx supabase migration up --local` for subsequent pending migrations. Use `npx supabase status` to locate the API and keys for your instance.
4. Copy `.env.example` to `.env.local`. Fill in the backend and authentication settings below and restart the Next.js process. Follow [backend provisioning](docs/backend-foundation.md) and [invitation onboarding](docs/accounts-invitations-v1.md) to establish the first authorized accounts.

## Environment

| Purpose | Variables |
| --- | --- |
| Authenticated backend | SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY |
| Account and invitation operations | SUPABASE_SERVICE_ROLE_KEY, LOGIN_CODE_PEPPER (generate at least 32 random bytes), APP_BASE_URL (the application's origin) |
| Hosted email delivery | RESEND_API_KEY, INVITATION_FROM_EMAIL (verified sender) |
| Development-only email capture | WRENQUE_LOCAL_EMAIL_TESTING, WRENQUE_LOCAL_SMTP_HOST, WRENQUE_LOCAL_SMTP_PORT, WRENQUE_LOCAL_EMAIL_FROM. Enable the matching SMTP port on the disposable local stack before using capture. |
| Optional server-backed operations | NEXT_PUBLIC_WRENQUE_SERVER_PERSISTENCE, WRENQUE_SERVER_PERSISTENCE_ENABLED, WRENQUE_CONTROLLER_ENFORCEMENT_ENABLED. Keep the defaults for ordinary setup. The public gate uses enabled/disabled and the two server gates use true/false. They must agree. |
| Restricted integration development | WRENQUE_PIKOL_ORGANIZER_SIGNING_KEY is reserved for internal organizer attestation. Leave it unset in ordinary development. |

Store secrets in your local environment or the hosting provider's protected settings. A private repository invitation grants source access only. Use a dedicated development database and synthetic records. See [operational persistence](docs/central-live-persistence-v1.md) and [controller enforcement](docs/exclusive-device-control-v1.md) before testing venue writes or device takeover.

## Verification

For a production build, set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY for your own development stack before running the build. Next.js evaluates the authenticated player profile route during build discovery. A clean install with both variables empty fails at that step.

Run `npm run typecheck`, `npm run lint` and `npm run build`. List named suites with `npm run`. Examples include `npm run test:autofill-skills`, `npm run test:winners-vs-losers` and `npm run test:lock-in-partners`. Run standalone suites with `npx tsx app/wrenque/social-mixer.acceptance.ts` or `npx tsx app/wrenque/tournament-play.acceptance.ts`. Run SQL tests against an isolated local stack with `npx supabase test db --local`. Real controller and Python integration fixtures have separate connection requirements. Verify that every connection targets your disposable stack before running them.

If the sign-in page loads but authentication fails, check the Docker engine, local stack status, API URL and mail capture configuration. If a local port is occupied, inspect `supabase/config.toml` before creating your development stack. Restart the dev server after changing environment variables. For production, use a dedicated hosted database, HTTPS origin and working email sender. The personal Vercel project tracks GitHub main, so coordinate pushes with the release owner.

The synthetic matchmaking stress audit runs with `npx tsx qa/matchmaking-stress.mjs`. It prints a temporary directory containing per-player trajectories, deterministic cases and simulation metrics.
