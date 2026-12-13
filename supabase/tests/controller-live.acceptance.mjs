import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
let apiUrl = process.env.QA_SUPABASE_URL;
let anonKey = process.env.QA_SUPABASE_ANON_KEY;
let serviceKey = process.env.QA_SUPABASE_SERVICE_KEY;
let dockerExe = process.env.QA_DOCKER_EXE;
let dbContainer = process.env.QA_DB_CONTAINER;

if (!apiUrl || !anonKey || !serviceKey) {
  const dockerDir = path.join(process.env.LOCALAPPDATA ?? "", "Programs", "DockerDesktop", "resources", "bin");
  const cliEnv = {
    ...process.env,
    PATH: `${dockerDir}${path.delimiter}${process.env.PATH ?? ""}`,
  };
  const cliPath = path.join(repoRoot, "node_modules", "supabase", "dist", "supabase.js");
  const output = execFileSync(process.execPath, [cliPath, "status", "-o", "env"], {
    cwd: repoRoot,
    env: cliEnv,
    encoding: "utf8",
  });
  const localValues = Object.fromEntries(
    output.split(/\r?\n/).flatMap((line) => {
      const match = line.match(/^([A-Z_]+)=(.*)$/);
      return match ? [[match[1], match[2].trim().replace(/^"|"$/g, "")]] : [];
    }),
  );
  apiUrl ??= localValues.API_URL;
  anonKey ??= localValues.ANON_KEY;
  serviceKey ??= localValues.SERVICE_ROLE_KEY;
  dockerExe ??= path.join(dockerDir, process.platform === "win32" ? "docker.exe" : "docker");
  const config = readFileSync(path.join(repoRoot, "supabase", "config.toml"), "utf8");
  const projectId = config.match(/^project_id\s*=\s*"([^"]+)"/m)?.[1];
  dbContainer ??= `supabase_db_${projectId?.toLowerCase()}`;
}

assert(apiUrl && new URL(apiUrl).hostname === "127.0.0.1", "QA_SUPABASE_URL must target local Supabase");
assert(anonKey && serviceKey, "Local Supabase anon and service keys are required");
assert(dockerExe && dbContainer, "QA Docker executable and database container are required");
assert(existsSync(dockerExe), "Docker CLI was not found at QA_DOCKER_EXE or the Docker Desktop path");

const request = async (url, key, bearer, body, method = "POST") => {
  const response = await fetch(url, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${bearer}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let value;
  try {
    value = text ? JSON.parse(text) : null;
  } catch {
    value = text;
  }
  return { status: response.status, ok: response.ok, value };
};

const requireOk = (result, label) => {
  const detail = result.value && typeof result.value === "object"
    ? result.value.msg ?? result.value.message ?? result.value.error_description ?? result.value.error
    : undefined;
  assert(result.ok, `${label} failed with HTTP ${result.status}${detail ? `: ${detail}` : ""}`);
  return result.value;
};

const rpc = (token, name, body) =>
  request(`${apiUrl}/rest/v1/rpc/${name}`, anonKey, token, body);

const sql = (statement) =>
  execFileSync(
    dockerExe,
    ["exec", dbContainer, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", "-c", statement],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const createAuthUser = async (email, password) => {
  const created = requireOk(
    await request(`${apiUrl}/auth/v1/admin/users`, serviceKey, serviceKey, {
      email,
      password,
      email_confirm: true,
    }),
    "Create disposable Auth user",
  );
  requireOk(
    await request(
      `${apiUrl}/rest/v1/profiles?user_id=eq.${created.id}`,
      serviceKey,
      serviceKey,
      { account_status: "active" },
      "PATCH",
    ),
    "Activate disposable QA account",
  );
  return created.id;
};

const signInSession = async (email, password) => {
  const login = requireOk(
    await request(`${apiUrl}/auth/v1/token?grant_type=password`, anonKey, anonKey, { email, password }),
    "Create real password-authenticated provider session",
  );
  return { accessToken: login.access_token };
};

const registerTrustedSession = async (userId, token, label) => {
  const deviceHash = createHash("sha256").update(randomBytes(32)).digest("hex");
  requireOk(
    await request(`${apiUrl}/rest/v1/trusted_devices`, serviceKey, serviceKey, {
      user_id: userId,
      device_key_sha256: deviceHash,
      display_label: label,
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    }),
    "Create disposable trusted-device record",
  );
  assert.equal(
    requireOk(
      await rpc(token, "register_trusted_device_session", { p_device_key_sha256: deviceHash }),
      "Register authenticated provider session",
    ),
    true,
  );
};

const createVenue = async (userId) => {
  const slug = `qa-controller-${randomUUID().slice(0, 12)}`;
  const venueRows = requireOk(
    await request(`${apiUrl}/rest/v1/venues`, serviceKey, serviceKey, {
      slug,
      name: "Disposable Controller Concurrency QA",
      created_by: userId,
    }),
    "Create disposable venue",
  );
  const venueId = venueRows[0]?.id;
  assert(venueId, "Venue creation did not return an id");
  requireOk(
    await request(`${apiUrl}/rest/v1/venue_memberships`, serviceKey, serviceKey, {
      venue_id: venueId,
      user_id: userId,
      role: "venue_admin",
      membership_status: "active",
    }),
    "Create disposable Venue Admin membership",
  );
  return venueId;
};

const getStatus = async (token, venueId) =>
  requireOk(await rpc(token, "venue_controller_status", { p_venue_id: venueId }), "Read controller status");

const concurrentSaveAndTakeover = async ({ owner, taker, venueId, generation, version, snapshot }) => {
  const lockSession = spawn(
    dockerExe,
    ["exec", "-i", dbContainer, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  const lines = createInterface({ input: lockSession.stdout });
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out acquiring the venue-row test lock")), 10000);
    lines.on("line", (line) => {
      if (line.endsWith(":LOCK_READY")) {
        clearTimeout(timeout);
        resolve();
      }
    });
    lockSession.once("error", reject);
  });

  lockSession.stdin.write(
    `BEGIN; SELECT id FROM public.venues WHERE id='${venueId}'::uuid FOR UPDATE; SELECT pg_backend_pid() || ':LOCK_READY';\n`,
  );
  await ready;
  let released = false;
  try {
    const changedSnapshot = structuredClone(snapshot);
    changedSnapshot.sessions[0].name = "Serialized overlap QA save";
    const savePromise = rpc(owner.accessToken, "save_venue_operational_state", {
      p_venue_id: venueId,
      p_expected_version: version,
      p_idempotency_key: randomUUID(),
      p_operation_type: "serialized-overlap-test",
      p_snapshot: changedSnapshot,
      p_controller_generation: generation,
    });
    await wait(100);
    const takeoverPromise = rpc(taker.accessToken, "acquire_venue_controller", {
      p_venue_id: venueId,
      p_confirm_takeover: true,
    });

    let lockWaiters = 0;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      lockWaiters = Number(
        sql(
          "select count(*) from pg_stat_activity where datname='postgres' and wait_event_type='Lock' and (query like '%save_venue_operational_state%' or query like '%acquire_venue_controller%')",
        ),
      );
      if (lockWaiters >= 2) break;
      await wait(75);
    }
    assert(lockWaiters >= 2, `Expected both HTTP transactions to overlap on the locked venue row; observed ${lockWaiters}`);

    lockSession.stdin.write("COMMIT;\n");
    released = true;
    const [saveResult, takeoverResult] = await Promise.all([savePromise, takeoverPromise]);
    lockSession.stdin.end();
    await new Promise((resolve, reject) => {
      lockSession.once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`Lock test psql exited ${code}`))));
    });

    assert(takeoverResult.ok, `Overlapping takeover failed with HTTP ${takeoverResult.status}`);
    assert.equal(takeoverResult.value.status, "owned");
    const savedVersion = saveResult.ok ? Number(saveResult.value) : version;
    assert(saveResult.ok || saveResult.status >= 400, "Save must either commit before transfer or be rejected after transfer");
    const stored = requireOk(
      await request(
        `${apiUrl}/rest/v1/venue_operational_state?venue_id=eq.${venueId}&select=state_version,snapshot`,
        serviceKey,
        serviceKey,
        undefined,
        "GET",
      ),
      "Read resulting server state version",
    );
    const actualVersion = Number(stored[0]?.state_version ?? 0);
    assert.equal(actualVersion, savedVersion, "A rejected or transferred write must not commit after takeover");
    const expectedSnapshot = actualVersion === version ? snapshot : changedSnapshot;
    assert.deepEqual(stored[0]?.snapshot, expectedSnapshot, "The authoritative session snapshot matches the winning serialized save");
    const ownerStatus = await getStatus(owner.accessToken, venueId);
    const takerStatus = await getStatus(taker.accessToken, venueId);
    assert.equal(takerStatus.status, "owned");
    assert.equal(ownerStatus.status, "controlled_elsewhere");

    return { lockWaiters, saveHttpStatus: saveResult.status, savedVersion: actualVersion, takeoverGeneration: takeoverResult.value.generation };
  } finally {
    if (!released && lockSession.exitCode === null) {
      lockSession.stdin.write("ROLLBACK;\n");
      lockSession.stdin.end();
    }
    lines.close();
  }
};

let gatesTouched = false;
try {
  const runId = randomUUID();
  const email = `qa-${runId}@example.test`;
  const password = `QaOnly-${randomBytes(24).toString("base64url")}!`;
  const userId = await createAuthUser(email, password);
  const deviceA = await signInSession(email, password);
  const deviceB = await signInSession(email, password);
  await registerTrustedSession(userId, deviceA.accessToken, "QA device A");
  await registerTrustedSession(userId, deviceB.accessToken, "QA device B");
  const venueId = await createVenue(userId);

  sql("update public.wrenque_release_flags set enabled=true where flag_key in ('controller_enforcement','server_persistence')");
  gatesTouched = true;

  const first = requireOk(
    await rpc(deviceA.accessToken, "acquire_venue_controller", { p_venue_id: venueId, p_confirm_takeover: false }),
    "Initial controller acquisition",
  );
  assert.equal(first.status, "owned");

  const playerIds = Array.from({ length: 14 }, () => randomUUID());
  const sessionId = randomUUID();
  const liveMatchId = randomUUID();
  const completedMatchId = randomUUID();
  const queuedGameId = randomUUID();
  const now = new Date().toISOString();
  const snapshot = {
    players: playerIds.map((id, index) => ({ id, name: `Disposable Queue Player ${index + 1}`, skillLevel: "beginner", createdAt: now })),
    sessions: [{
      id: sessionId, name: "Disposable live session", format: "Doubles", courtCount: 2,
      playerIds, waitingQueue: [playerIds[12], playerIds[13]], queueEnteredAt: { [playerIds[12]]: now, [playerIds[13]]: now },
      createdAt: now, status: "active", matches: [
        { id: liveMatchId, sessionId, courtId: "court-1", teamA: [playerIds[0], playerIds[1]], teamB: [playerIds[2], playerIds[3]], status: "live", startedAt: now, ranked: true },
        { id: completedMatchId, sessionId, courtId: "court-2", teamA: [playerIds[4], playerIds[5]], teamB: [playerIds[6], playerIds[7]], status: "completed", startedAt: now, completedAt: now, winner: "A", ranked: false },
      ], queuedGames: [
        { id: queuedGameId, sessionId, teamA: [playerIds[8], playerIds[9]], teamB: [playerIds[10], playerIds[11]], createdAt: now, ranked: false },
      ], kingQueenEnabled: false,
      kingQueenWaitingQueue: [], kingQueenAssignments: [], lockInPartners: [], lockInPartnersEnabled: false,
      winnersVsLosersEnabled: false, voiceMatchAnnouncerEnabled: false,
    }],
    activeSessionId: sessionId,
  };
  const initialSave = requireOk(await rpc(deviceA.accessToken, "save_venue_operational_state", {
    p_venue_id: venueId, p_expected_version: 0, p_idempotency_key: randomUUID(),
    p_operation_type: "full-session-snapshot-qa", p_snapshot: snapshot, p_controller_generation: first.generation,
  }), "Save a complete synthetic operational session");
  assert.equal(Number(initialSave), 1, "A complete session snapshot advances the authoritative revision");
  const restored = requireOk(await request(
    `${apiUrl}/rest/v1/venue_operational_state?venue_id=eq.${venueId}&select=state_version,snapshot`,
    serviceKey, serviceKey, undefined, "GET",
  ), "Read back saved operational session");
  assert.equal(Number(restored[0]?.state_version), 1);
  assert.deepEqual(restored[0]?.snapshot, snapshot, "Players, active session, FIFO queue and settings restore exactly from PostgreSQL");
  const sessionMetadata = requireOk(await request(
    `${apiUrl}/rest/v1/venue_live_sessions?venue_id=eq.${venueId}&id=eq.${sessionId}&select=name,session_status`,
    serviceKey, serviceKey, undefined, "GET",
  ), "Read operational session index");
  assert.equal(sessionMetadata[0]?.name, "Disposable live session");
  assert.equal(sessionMetadata[0]?.session_status, "active");

  const confirmation = requireOk(
    await rpc(deviceB.accessToken, "acquire_venue_controller", { p_venue_id: venueId, p_confirm_takeover: false }),
    "Unconfirmed takeover check",
  );
  assert.equal(confirmation.status, "takeover_confirmation_required");

  const takeover = requireOk(
    await rpc(deviceB.accessToken, "acquire_venue_controller", { p_venue_id: venueId, p_confirm_takeover: true }),
    "Confirmed controller takeover",
  );
  assert.equal(takeover.status, "owned");

  const staleWrite = await rpc(deviceA.accessToken, "save_venue_operational_state", {
    p_venue_id: venueId,
    p_expected_version: 0,
    p_idempotency_key: randomUUID(),
    p_operation_type: "stale-controller-test",
    p_snapshot: { players: [], sessions: [], activeSessionId: null },
    p_controller_generation: first.generation,
  });
  assert(!staleWrite.ok && staleWrite.status >= 400, "Stale controller write must be rejected");

  const race = await Promise.all([
    rpc(deviceA.accessToken, "acquire_venue_controller", { p_venue_id: venueId, p_confirm_takeover: true }),
    rpc(deviceB.accessToken, "acquire_venue_controller", { p_venue_id: venueId, p_confirm_takeover: true }),
  ]);
  assert(race.every((result) => result.ok), "Both concurrent requests should serialize successfully");
  const finalA = await getStatus(deviceA.accessToken, venueId);
  const finalB = await getStatus(deviceB.accessToken, venueId);
  assert.equal([finalA.status, finalB.status].filter((status) => status === "owned").length, 1);
  assert.equal([finalA.status, finalB.status].filter((status) => status === "controlled_elsewhere").length, 1);

  const current = finalA.status === "owned" ? deviceA : deviceB;
  const next = finalA.status === "owned" ? deviceB : deviceA;
  const currentStatus = finalA.status === "owned" ? finalA : finalB;
  const overlap = await concurrentSaveAndTakeover({ owner: current, taker: next, venueId, generation: currentStatus.generation, version: 1, snapshot });

  sql("update public.wrenque_release_flags set enabled=false where flag_key in ('controller_enforcement','server_persistence')");
  gatesTouched = false;

  const gates = sql("select string_agg(flag_key || '=' || enabled, ',' order by flag_key) from public.wrenque_release_flags where flag_key in ('controller_enforcement','server_persistence')");
  assert.equal(gates, "controller_enforcement=false,server_persistence=false");
  console.log(JSON.stringify({
    result: "PASS",
    authSessions: 2,
    firstAcquire: first.status,
    unconfirmedTakeover: confirmation.status,
    confirmedTakeover: takeover.status,
    staleWriteRejected: true,
    simultaneousTakeovers: race.map((result) => result.value.generation),
    finalControllerCount: 1,
    overlappingSaveAndTakeover: overlap,
    restoredSession: true,
    releaseGates: gates,
  }, null, 2));
} finally {
  if (gatesTouched) {
    sql("update public.wrenque_release_flags set enabled=false where flag_key in ('controller_enforcement','server_persistence')");
  }
}
