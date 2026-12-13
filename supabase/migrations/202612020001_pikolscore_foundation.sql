-- Internal storage only. No client roles or RPCs are granted access.
create schema pikol_internal;
revoke all on schema pikol_internal from public, anon, authenticated, service_role;

create domain pikol_internal.verifier as bytea check (octet_length(value)=32);
create table pikol_internal.devices (
 id uuid primary key default gen_random_uuid(),
 credential_verifier pikol_internal.verifier not null unique,
 issued_at timestamptz not null, expires_at timestamptz not null check(expires_at>issued_at),
 revoked_at timestamptz, connection_revision bigint not null default 0 check(connection_revision>=0),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table pikol_internal.invitations (
 id uuid primary key default gen_random_uuid(),
 venue_id uuid not null, session_id uuid not null, court_id text not null check(length(court_id)>0),
 controller_generation bigint not null check(controller_generation>0),
 qr_verifier pikol_internal.verifier not null unique, code_verifier pikol_internal.verifier not null,
 created_at timestamptz not null default now(), expires_at timestamptz not null check(expires_at>created_at),
 closed_at timestamptz, closed_kind text check(closed_kind in ('expired','replaced','revoked','redeemed')),
 check((closed_at is null)=(closed_kind is null)),
 foreign key(venue_id,session_id) references public.venue_live_sessions(venue_id,id),
 unique(id,venue_id,session_id,court_id,controller_generation)
);
create unique index pikol_current_invitation_court on pikol_internal.invitations(venue_id,session_id,court_id) where closed_at is null;
create unique index pikol_current_invitation_code on pikol_internal.invitations(code_verifier) where closed_at is null;
-- Issuance must close expired rows before inserting. A partial index cannot use now().
create index pikol_invitation_expiry on pikol_internal.invitations(expires_at) where closed_at is null;

create table pikol_internal.requests (
 id uuid primary key default gen_random_uuid(), request_key text not null,
 device_id uuid not null references pikol_internal.devices,
 invitation_id uuid not null unique, venue_id uuid not null, session_id uuid not null, court_id text not null,
 controller_generation bigint not null,
 display_name text not null check(length(btrim(display_name)) between 1 and 80 and display_name !~ '[[:cntrl:]]'),
 payload_hash pikol_internal.verifier not null,
 status text not null default 'pending' check(status in ('pending','approved','rejected','canceled')),
 created_at timestamptz not null default now(), decided_at timestamptz, decided_by uuid references auth.users,
 unique(device_id,request_key),
 unique(id,device_id,venue_id,session_id,court_id,controller_generation),
 foreign key(invitation_id,venue_id,session_id,court_id,controller_generation)
 references pikol_internal.invitations(id,venue_id,session_id,court_id,controller_generation)
);
create table pikol_internal.assignments (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null unique, device_id uuid not null, venue_id uuid not null, session_id uuid not null, court_id text not null,
 generation bigint not null check(generation>0), controller_generation bigint not null,
 approved_by uuid not null references auth.users, approved_at timestamptz not null default now(),
 released_at timestamptz, released_kind text check(released_kind in ('released','revoked','session_closed')),
 check((released_at is null)=(released_kind is null)),
 unique(id,device_id,generation,venue_id,session_id,court_id),
 foreign key(request_id,device_id,venue_id,session_id,court_id,controller_generation)
 references pikol_internal.requests(id,device_id,venue_id,session_id,court_id,controller_generation)
);
create unique index pikol_active_court_assignment on pikol_internal.assignments(venue_id,session_id,court_id) where released_at is null;
create unique index pikol_active_device_assignment on pikol_internal.assignments(device_id) where released_at is null;

-- The execution row owns occupancy and scoring revision together, separately from organizer snapshots.
create table pikol_internal.executions (
 id uuid primary key default gen_random_uuid(),
 venue_id uuid not null, session_id uuid not null, court_id text not null check(length(court_id)>0),
 official_match_id text not null check(length(official_match_id)>0), origin text not null,
 previous_execution_id uuid unique check(previous_execution_id<>id),
 status text not null default 'assigned' check(status in ('assigned','live','result_pending','review_required','completed','canceled')),
 revision bigint not null default 0 check(revision>=0),
 teams jsonb not null check(jsonb_typeof(teams)='array' and jsonb_array_length(teams)=2),
 rules jsonb not null check(jsonb_typeof(rules)='object'),
 engine jsonb check(jsonb_typeof(engine)='object'), undo_history jsonb not null default '[]' check(jsonb_typeof(undo_history)='array'),
 clock jsonb not null default '{}' check(jsonb_typeof(clock)='object'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 ended_at timestamptz, end_reason text,
 check((ended_at is not null)=(status in ('completed','canceled'))),
 foreign key(venue_id,session_id) references public.venue_live_sessions(venue_id,id),
 unique(id,venue_id,session_id,court_id), unique(id,venue_id,session_id,official_match_id),
 foreign key(previous_execution_id,venue_id,session_id,official_match_id)
 references pikol_internal.executions(id,venue_id,session_id,official_match_id)
);
create unique index pikol_unresolved_court on pikol_internal.executions(venue_id,session_id,court_id) where ended_at is null;
create unique index pikol_unresolved_match on pikol_internal.executions(venue_id,session_id,official_match_id) where ended_at is null;

create table pikol_internal.receipts (
 id uuid primary key default gen_random_uuid(), action_key text not null,
 device_id uuid references pikol_internal.devices, organizer_id uuid references auth.users,
 venue_id uuid not null, session_id uuid not null, court_id text not null,
 assignment_id uuid, assignment_generation bigint, execution_id uuid,
 payload_hash pikol_internal.verifier not null, accepted_revision bigint check(accepted_revision>=0),
 outcome text not null, created_at timestamptz not null default now(), retain_until timestamptz,
 check(num_nonnulls(device_id,organizer_id)=1),
 check((assignment_id is null and assignment_generation is null)
       or (assignment_id is not null and assignment_generation is not null and device_id is not null)),
 unique(device_id,action_key), unique(organizer_id,action_key),
 foreign key(venue_id,session_id) references public.venue_live_sessions(venue_id,id),
 foreign key(assignment_id,device_id,assignment_generation,venue_id,session_id,court_id)
 references pikol_internal.assignments(id,device_id,generation,venue_id,session_id,court_id),
 foreign key(execution_id,venue_id,session_id,court_id) references pikol_internal.executions(id,venue_id,session_id,court_id)
);
create table pikol_internal.submissions (
 id uuid primary key default gen_random_uuid(), execution_id uuid not null references pikol_internal.executions,
 scoring_revision bigint not null check(scoring_revision>=0),
 score_a integer not null check(score_a>=0), score_b integer not null check(score_b>=0),
 winner smallint not null check((winner=0 and score_a>score_b) or (winner=1 and score_b>score_a)),
 submitted_at timestamptz not null default now(), previous_submission_id uuid check(previous_submission_id<>id),
 reviewed_by uuid references auth.users, reviewed_at timestamptz, review_reason text,
 unique(execution_id,scoring_revision), unique(id,execution_id),
 foreign key(previous_submission_id,execution_id) references pikol_internal.submissions(id,execution_id)
);
create table pikol_internal.official_decisions (
 execution_id uuid not null references pikol_internal.executions, revision bigint not null check(revision>0),
 submission_id uuid, organizer_id uuid not null references auth.users,
 kind text not null check(kind in ('confirmed','amended','canceled')),
 score_a integer, score_b integer, winner smallint, reason text, decided_at timestamptz not null default now(),
 primary key(execution_id,revision),
 foreign key(submission_id,execution_id) references pikol_internal.submissions(id,execution_id),
 check(case when kind='canceled' then num_nonnulls(score_a,score_b,winner)=0
       else num_nonnulls(score_a,score_b,winner)=3 and least(score_a,score_b)>=0 and
         ((winner=0 and score_a>score_b) or (winner=1 and score_b>score_a)) end)
);
create unique index pikol_one_confirmation on pikol_internal.official_decisions(execution_id) where kind='confirmed';

alter table pikol_internal.devices enable row level security;
alter table pikol_internal.invitations enable row level security;
alter table pikol_internal.requests enable row level security;
alter table pikol_internal.assignments enable row level security;
alter table pikol_internal.executions enable row level security;
alter table pikol_internal.receipts enable row level security;
alter table pikol_internal.submissions enable row level security;
alter table pikol_internal.official_decisions enable row level security;
revoke all on all tables in schema pikol_internal from public, anon, authenticated, service_role;

insert into public.wrenque_release_flags(flag_key,enabled) values ('pikolscore_integration',false);

-- A future issuer calls this in its issuance transaction before claiming a code.
create function pikol_internal.close_expired_invitations()
returns void language sql set search_path='' as $$
 update pikol_internal.invitations set closed_at=statement_timestamp(),closed_kind='expired'
 where closed_at is null and expires_at<=statement_timestamp()
$$;
revoke all on function pikol_internal.close_expired_invitations() from public, anon, authenticated, service_role;
