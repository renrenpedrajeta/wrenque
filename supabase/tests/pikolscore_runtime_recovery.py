"""Internal-only disposable PostgreSQL acceptance fixtures."""
from concurrent.futures import ThreadPoolExecutor
import json
import secrets
import time
import uuid


def verify_recovery(ok, run, deny, organizer, invite, fixture, venue, session, actor):
    def status(token):
        data = json.loads(ok(f"select pikol_internal.runtime_device('status','{token}')", "device"))
        assert set(data) <= {"status", "revision"}
        return data

    def request(token, court):
        signed = organizer("issue", court=court)
        issued = json.loads(ok(signed, "organizer"))
        deny(signed, "organizer", "already processed")
        return json.loads(ok(invite("redeem", token, qr=issued["token"], req=str(uuid.uuid4())), "device"))["request_id"]

    def concurrent(left, right, left_role, right_role):
        # Hold the first operation's locks until the second backend is waiting.
        tag = "qa_" + secrets.token_hex(6)
        with ThreadPoolExecutor(2) as pool:
            first = pool.submit(run, f"begin; {left.rstrip(';')}; select pg_sleep(7) /*{tag}*/; commit;", left_role)
            end = time.monotonic() + 12
            while ok(f"select exists(select from pg_stat_activity where pid<>pg_backend_pid() and query like '%{tag}%' and wait_event='PgSleep')") != "t":
                if first.done() or time.monotonic() >= end:
                    raise AssertionError("First race participant did not reach the hold point")
            second = pool.submit(run, right, right_role)
            blocked = ok("select exists(select from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and cardinality(pg_blocking_pids(pid))>0)")
            while blocked != "t" and not first.done() and not second.done():
                blocked = ok("select exists(select from pg_stat_activity where wait_event_type='Lock' and cardinality(pg_blocking_pids(pid))>0)")
            assert blocked == "t", "Could not observe the competing transaction waiting"
            return first.result(), second.result()

    c1, c2 = "court-1", "court-2"
    a, b, c, d = [secrets.token_urlsafe(32) for _ in range(4)]
    assert status(a)["status"] == "unknown"
    q1, q2 = request(a,c1), request(b,c1)
    assert status(a)["status"] == "pending"
    approve = lambda target,court: organizer("approve", target=target, court=court)
    result, other = concurrent(approve(q1,c1), approve(q2,c1), "organizer","organizer")
    assert result.returncode == 0 and other.returncode and "pikol_active_court_assignment" in other.stderr
    print("PASS concurrent approval for one court", flush=True)
    assert status(a)["status"] == "approved"
    target = ok(f"select id from pikol_internal.assignments where request_id='{q1}'")
    gen = ok(f"select generation from pikol_internal.assignments where id='{target}'")
    ok(organizer("revoke",target=target,assignment_generation=int(gen)), "organizer")
    assert status(a)["status"] == "revoked"
    ok(organizer("reject",target=q2), "organizer")
    assert status(b)["status"] == "rejected"
    q3,q4 = request(a,c1),request(a,c2)
    result,other = concurrent(approve(q3,c1),approve(q4,c2),"organizer","organizer")
    assert result.returncode == 0 and other.returncode and "pikol_active_device_assignment" in other.stderr
    assert status(a)["status"] == "approved"
    print("PASS concurrent approval of one device on two courts", flush=True)

    pending=request(c,c2)
    cancel=f"select pikol_internal.runtime_device('cancel','{c}','{pending}',null,'cancel-1')"
    assert ok(cancel,"device") == ok(cancel,"device")
    assert status(c)["status"] == "unpaired"
    newer=request(c,c2)
    ok(cancel,"device")
    assert status(c)["status"] == "pending"
    ok(f"update pikol_internal.devices set issued_at=now()-interval '2 days',expires_at=now()-interval '1 day' where id=(select device_id from pikol_internal.requests where id='{newer}')")
    deny(approve(newer,c2),"organizer","eligible")
    expired=status(c)
    assert expired["status"]=="expired" and status(c)==expired
    assert ok(f"select status from pikol_internal.requests where id='{newer}'")=="canceled"
    print("PASS cancellation retry, stale cancellation and expired pending cleanup",flush=True)

    replacement=request(d,c1)
    ok(f"update pikol_internal.devices set issued_at=now()-interval '2 days',expires_at=now()-interval '1 day' where id=(select device_id from pikol_internal.requests where id='{q3}')")
    result,other=concurrent(approve(replacement,c1),f"select pikol_internal.runtime_device('status','{a}')","organizer","device")
    assert result.returncode==0 and other.returncode==0 and status(d)["status"]=="approved"
    print("PASS replacement approval and expiration reconciliation",flush=True)

    play=fixture[fixture.index("insert into pikol_internal.executions"):fixture.index("create temp table play_before")]
    ok(play)
    def snapshot():
        return ok("select jsonb_build_array((select jsonb_agg(to_jsonb(e) order by id) from pikol_internal.executions e),(select jsonb_agg(to_jsonb(s) order by id) from pikol_internal.submissions s),(select snapshot from public.venue_operational_state))")
    before=snapshot()
    ok(f"update public.venue_controller_ownership set lease_expires_at=now()-interval '1 minute' where venue_id='{venue}'")
    assert status(d)["status"]=="approved"
    ok(f"update public.venue_controller_ownership set lease_expires_at=now()+interval '1 day' where venue_id='{venue}'")
    pending=request(b,c2)
    second=str(uuid.uuid4())
    ok(f"insert into public.user_sessions(provider_session_id,user_id,expires_at) values('{second}','{actor}',now()+interval '1 hour')")
    ok(organizer("issue",court=c1),"organizer")
    ok("update public.wrenque_release_flags set enabled=true where flag_key in ('controller_enforcement','server_persistence')")
    try:
        claims=json.dumps({"session_id":second})
        rpc=f"set local role authenticated; set local request.jwt.claim.sub='{actor}'; set local request.jwt.claims='{claims}'; select public.acquire_venue_controller('{venue}',true)"
        result,other=concurrent(rpc,approve(pending,c2),None,"organizer")
        assert result.returncode==0 and other.returncode and "Court authorization denied" in other.stderr
        assert ok(f"select generation from public.venue_controller_ownership where venue_id='{venue}'")=="2"
        assert before==snapshot() and status(d)["status"]=="revoked"
        print("PASS actual controller takeover racing approval; result, execution, snapshot preserved",flush=True)
    finally:
        ok("update public.wrenque_release_flags set enabled=false where flag_key in ('controller_enforcement','server_persistence')")
