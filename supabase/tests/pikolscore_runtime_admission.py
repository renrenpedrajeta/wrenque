# Run only against the disposable 02B-R database with its limiter link provisioned.
import concurrent.futures
import subprocess
import sys
import time

db = sys.argv[1]
assert db.startswith(("supabase_db_pikol02brqa-", "supabase_db_pikol02bfqa-"))

def sql(query):
    return subprocess.run(
        ["docker", "exec", "-i", db, "psql", "-U", "supabase_admin", "-d", "postgres", "-XAtq", "-v", "ON_ERROR_STOP=1"],
        input=query, text=True, capture_output=True,
    )

def scalar(query):
    result = sql(query)
    assert result.returncode == 0, result.stderr
    return result.stdout.strip()

runtime = "set session authorization pikol_pairing_runtime;"
call = "select pikol_internal.runtime_invitation('preview',repeat('A',43),repeat('A',43),null);"
def rejected(query, message):
    result = sql(runtime + query)
    assert result.returncode and message in result.stderr, result.stderr

rejected(call, "Integration disabled")
rejected("select * from pikol_internal.preview(repeat('A',43),null);", "permission denied")
rejected("select * from pikol_internal.devices;", "permission denied")
rejected("set role postgres;", "permission denied")
try:
    scalar("""update public.wrenque_release_flags set enabled=true where flag_key='pikolscore_integration';
              update pikol_internal.rate_limits set allowance=3 where dimension='aggregate';
              insert into pikol_internal.rate_buckets values(0,'aggregate',decode(repeat('00',32),'hex'),1);""")
    rejected("begin;" + call + "rollback;", "Invalid invitation")
    assert scalar("select attempts from pikol_internal.rate_buckets where dimension='aggregate'") == "1"
    assert scalar("select count(*) from pikol_internal.rate_buckets where bucket_minute=0") == "0"
    calls = [call.replace("repeat('A',43)", f"repeat('{ch}',42)||'A'", 1) for ch in "BCDEFG"]
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        errors = list(pool.map(lambda query: sql(runtime + query).stderr, calls))
    assert sum("Invalid invitation" in e for e in errors) == 2, errors
    assert sum("Pairing admission denied" in e for e in errors) == 4, errors
    assert scalar("select attempts from pikol_internal.rate_buckets where dimension='aggregate'") == "7"
    scalar("update pikol_internal.rate_limits set allowance=240 where dimension='aggregate'; update pikol_internal.rate_limits set allowance=1 where dimension='manual'; delete from pikol_internal.rate_buckets;")
    minute = lambda: int(scalar("select floor(extract(epoch from clock_timestamp())/60)::bigint"))
    remaining = lambda: float(scalar("select 60-mod(extract(epoch from clock_timestamp()),60)"))
    if remaining() < 12:
        time.sleep(remaining()+0.2)
    manual = lambda code: f"select pikol_internal.runtime_invitation('preview',repeat('A',43),null,'{code}');"
    start = minute()
    rejected(manual("ABCD2345"),"Invalid invitation")
    rejected(manual("ab-cd 2345"),"Pairing admission denied")
    rejected(manual("ABCD2346"),"Invalid invitation")
    assert minute()==start
    time.sleep(remaining()+0.3)
    assert minute()>start
    rejected(manual("ABCD2345"),"Invalid invitation")
    print("PASS normalized manual throttling, independent selector, real UTC-minute rollover")
    print("PASS rollback durability, cleanup, independent-session aggregate race, unknown and rotating devices, runtime denials")
finally:
    scalar("""update public.wrenque_release_flags set enabled=false where flag_key='pikolscore_integration';
              update pikol_internal.rate_limits set allowance=12 where dimension='manual';
              update pikol_internal.rate_limits set allowance=240 where dimension='aggregate';
              delete from pikol_internal.rate_buckets;""")

