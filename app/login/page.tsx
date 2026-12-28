import WrenQueLogo from "@/app/wrenque/components/wrenque-logo";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LoginForm } from "@/app/login/login-form";
import { ResumeSessionForm } from "@/app/login/resume-session-form";
import { BackendAuthorizationError } from "@/app/wrenque/server/supabase";
import { requireActiveAccount } from "@/app/wrenque/server/venue-access";
import { createSupabaseServerClient } from "@/app/wrenque/server/supabase";

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const hasLoginNotice = Boolean(
    params.error || params.sessionExpired || params.accepted || params.passwordReset ||
    params.loggedOut || params.accountSwitch || params.logoutWarning,
  );
  let resumeSession = false;
  let sessionCheckFailed = false;
  if (!hasLoginNotice) {
    const cookieStore = await cookies();
    const hasPendingDeviceChallenge = Boolean(cookieStore.get("wq-device-challenge")?.value);
    if (hasPendingDeviceChallenge) {
      const supabase = await createSupabaseServerClient();
      const { data: { user }, error } = await supabase.auth.getUser();
      if (!error && user) redirect("/verify-device");
    } else {
      try {
        await requireActiveAccount();
        resumeSession = true;
      } catch (error) {
        sessionCheckFailed = error instanceof BackendAuthorizationError && error.status === 503;
      }
    }
  }
  if (resumeSession) return <main className="wq-auth"><section className="wq-auth-card">
    <p className="wq-admin-eyebrow"><WrenQueLogo className="inline-block h-auto w-32 align-middle" /></p><h1>Welcome back</h1>
    <p>Your secure sign-in is still active.</p>
    <ResumeSessionForm next={params.next ?? "/wrenque"} />
  </section></main>;
  return (
    <main className="wq-auth">
      <section className="wq-auth-card" aria-labelledby="login-title">
        <p className="wq-admin-eyebrow"><WrenQueLogo className="inline-block h-auto w-32 align-middle" /></p>
        <h1 id="login-title">Welcome back</h1>
        <p>Sign in to manage your venue.</p>
        {params.error && <p role="alert" className="wq-admin-error">{params.error}</p>}
        {params.sessionExpired && <p role="status" className="wq-admin-error">Your session ended. Sign in again to continue.</p>}
        {params.accepted && <p role="status" className="wq-admin-success">Your invitation was accepted. Sign in to continue.</p>}
        {params.passwordReset && <p role="status" className="wq-admin-success">Password updated. Sign in again on this device.</p>}
        {params.loggedOut && <p role="status" className="wq-admin-success">You’re signed out.</p>}
        {params.accountSwitch && <p role="status" className="wq-admin-success">You can now sign in with a different account.</p>}
        {params.logoutWarning && <p role="alert" className="wq-admin-error">You’re signed out. Your saved venue data is safe, but control may take a moment to become available on another device.</p>}
        {sessionCheckFailed && <p role="alert" className="wq-admin-error">We couldn’t verify your sign-in right now. Please reload this page and try again.</p>}
        <LoginForm next={params.next ?? ""} />
      </section>
    </main>
  );
}
