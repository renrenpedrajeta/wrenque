import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/app/wrenque/server/supabase";
import { VerificationForm } from "@/app/verify-device/verification-form";

export const dynamic = "force-dynamic";

export default async function VerifyDevicePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const store = await cookies();
  if (!store.get("wq-device-challenge")) redirect("/login?sessionExpired=1");
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user?.email) redirect("/login?sessionExpired=1");

  return (
    <main className="wq-auth">
      <section className="wq-auth-card" aria-labelledby="verify-device-title">
        <p className="wq-admin-eyebrow">NEW DEVICE</p>
        <h1 id="verify-device-title">Verify your device</h1>
        <p>Enter the six-digit code sent to <strong>{user.email}</strong>. It expires in 10 minutes.</p>
        {params.error && <p role="alert" className="wq-admin-error">{params.error}</p>}
        {params.sent && <p role="status" className="wq-admin-success">A new code was sent. The previous code no longer works.</p>}
        <VerificationForm />
      </section>
    </main>
  );
}
