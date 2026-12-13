"""Run only in a fresh disposable 02B-F container. Provision ephemeral logins."""
import concurrent.futures
import hashlib
import hmac
import json
from pathlib import Path
import secrets
import subprocess
import sys
import time

db = sys.argv[1]
assert db.startswith("supabase_db_pikol02bfqa-")
def cmd(*args):
    return ["docker", "exec", "-i", db, *args]

def run(query, role=None):
    args = ["psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-d", "postgres"]
    if role:
        args = ["env", "PGPASSWORD="+passwords[role], *args, "-h", host, "-U", "pikol_qa_"+role]
    else:
        args += ["-U", "supabase_admin"]
    return subprocess.run(cmd(*args), input=query, text=True, capture_output=True)

def ok(query, role=None):
    result = run(query, role)
    assert not result.returncode, "Unexpected SQL failure: " + result.stderr.splitlines()[0]
    return result.stdout.strip()

def deny(query, role, reason):
    result = run(query, role)
    assert result.returncode and reason in result.stderr, result.stderr.splitlines()[:1]

def quote(value):
    return "'" + value.replace("'", "''") + "'"

host = json.loads(subprocess.check_output(["docker","inspect",db]))[0]["NetworkSettings"]["Networks"]
host = next(iter(host.values()))["IPAddress"]
key = secrets.token_hex(32)
invite_key = secrets.token_hex(32)
roles = dict(device="pikol_pairing_runtime", organizer="pikol_organizer_runtime", limiter="pikol_limiter_writer")
passwords = {role: secrets.token_hex(24) for role in roles}
for role, group in roles.items():
    ok(f"create role pikol_qa_{role} login inherit password {quote(passwords[role])}; grant {group} to pikol_qa_{role}; alter role pikol_qa_{role} set log_min_error_statement=panic; alter role pikol_qa_{role} set log_statement=none; alter role pikol_qa_{role} set log_parameter_max_length_on_error=0;")
ok(f"""create server pikol_limiter_link foreign data wrapper dblink_fdw options(host {quote(host)},dbname 'postgres',connect_timeout '3');
grant usage on foreign server pikol_limiter_link to postgres;
create user mapping for postgres server pikol_limiter_link options(user 'pikol_qa_limiter',password {quote(passwords['limiter'])});
insert into pikol_internal.organizer_signing_key values(true,decode('{key}','hex'));
insert into pikol_internal.runtime_secrets values(true,'{invite_key}');""")

v="11111111-1111-4111-8111-111111111111"
s="44444444-4444-4444-8444-444444444444"
actor="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
provider="22222222-2222-4222-8222-222222222222"
token="A"*43
other="B"*42+"A"
def organizer(op, **extra):
    body=json.dumps(dict(nonce=secrets.token_hex(16),aud="wrenque-pikol-organizer",op=op,venue=v,session=s,court="court-1",
                         generation=1,actor=actor,provider_session=provider,exp=int(time.time())+20)|extra)
    tag=hmac.new(bytes.fromhex(key),body.encode(),hashlib.sha256).hexdigest()
    return f"select pikol_internal.runtime_organizer({quote(body)},decode('{tag}','hex'));"

def invite(op, device, qr=None, code=None, req="r"):
    q=lambda value: "null" if value is None else quote(value)
    return f"select pikol_internal.runtime_invitation('{op}','{device}',{q(qr)},{q(code)},'{req}','Umpire QA');"

for role in roles:
    deny("select * from pikol_internal.devices;",role,"permission denied")
    deny("set role postgres;",role,"permission denied")
    deny("select * from pikol_internal.runtime_secrets;",role,"permission denied")
deny(organizer("status"),"device","permission denied")
deny(organizer("status"),"limiter","permission denied")
deny(invite("preview",token,qr=token),"organizer","permission denied")
deny(invite("preview",token,qr=token),"limiter","permission denied")
deny(organizer("status"),"organizer","Integration disabled")
fixture=Path("supabase/tests/pikolscore_internal_pairing.test.sql").read_text()
ok(fixture[fixture.index("insert into auth.users"):fixture.index("set local request.jwt.claim.sub")]+
   fixture[fixture.index("insert into public.venue_live_sessions"):fixture.index("create temp view issue_one")])
try:
    ok("update public.wrenque_release_flags set enabled=true where flag_key='pikolscore_integration'")
    deny("set request.jwt.claim.sub='"+actor+"';select pikol_internal.runtime_organizer('{}',decode('00','hex'));","organizer","attestation denied")
    deny(organizer("status",session=v),"organizer","Court authorization denied")
    deny(organizer("status",generation=7),"organizer","Court authorization denied")
    deny(organizer("status",actor=v),"organizer","Court authorization denied")
    first=json.loads(ok(organizer("issue"),"organizer"))
    deny(f"select * from pikol_internal.preview('{first['token']}',null);","device","permission denied")
    preview=json.loads(ok(invite("preview",token,code=first["code"].lower()),"device"))
    assert preview["court_id"]=="court-1"
    assert ok(f"select closed_at is null from pikol_internal.invitations where id='{first['invitation_id']}'")=="t"
    req=json.loads(ok(invite("redeem",token,code=first["code"]),"device"))["request_id"]
    assert json.loads(ok(organizer("status"),"organizer"))["pending"][0]["id"]==req
    assignment=json.loads(ok(organizer("approve",target=req),"organizer"))["assignment_id"]
    deny(f"select pikol_internal.runtime_device('release','{other}','{assignment}',2,'r')","device","no rows")
    release=f"select pikol_internal.runtime_device('release','{token}','{assignment}',2,'release');"
    assert ok(release,"device")==ok(release,"device")
    assert ok("select count(*) from pikol_internal.receipts")=="1"
    for mixed in (False,True):
        i=json.loads(ok(organizer("issue"),"organizer"))
        ops=[invite("redeem",token,qr=i["token"],req=f"race-{mixed}-1"),
             invite("redeem",other,code=i["code"] if mixed else None,qr=None if mixed else i["token"],req=f"race-{mixed}-2")]
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            outcomes=list(pool.map(lambda q:run(q,"device"),ops))
        assert sum(not p.returncode for p in outcomes)==1, [p.stderr.splitlines()[:1] for p in outcomes]
        assert all(not p.returncode or "Invalid invitation" in p.stderr for p in outcomes)
        assert ok(f"select count(*) from pikol_internal.requests where invitation_id='{i['invitation_id']}'")=="1"
    ok("alter server pikol_limiter_link rename to pikol_limiter_link_unavailable")
    try:
        deny(invite("preview",token,qr=token),"device","Pairing admission unavailable")
    finally:
        ok("alter server pikol_limiter_link_unavailable rename to pikol_limiter_link")
    deny(invite("preview",token,qr=token),"device","Invalid invitation")
    from pikolscore_runtime_recovery import verify_recovery
    verify_recovery(ok, run, deny, organizer, invite, fixture, v, s, actor)
    print("PASS actual runtime logins, forged claims and stale scope denial, preview/redemption, approval, release retry, two redemption races and fail-closed limiter recovery")
finally:
    ok("update public.wrenque_release_flags set enabled=false where flag_key='pikolscore_integration'")
