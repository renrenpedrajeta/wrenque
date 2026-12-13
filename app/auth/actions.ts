"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/app/wrenque/server/supabase";
import { hashLoginCode, hashTrustedDeviceCredential, newLoginCode, newTrustedDeviceCredential } from "@/app/wrenque/server/login-challenge";
import { sendDeviceVerificationEmail } from "@/app/wrenque/server/admin-clients";
import { assertSameOriginServerAction, canonicalAppBaseUrl, secureHttpOnlyCookie } from "@/app/wrenque/server/request-security";
import { requireActiveAccount, requireVenueAdmin } from "@/app/wrenque/server/venue-access";
import { passwordPolicyError } from "@/app/wrenque/lib/password-policy";
import { AUTH_SESSION_COOKIE_MAX_AGE_SECONDS } from "@/app/wrenque/lib/login-cookie-policy";
import { continueAfterAuthentication } from "@/app/venues/continue-access";

const DEVICE_COOKIE="wq-device-credential";
const CHALLENGE_COOKIE="wq-device-challenge";
const AUTH_NEXT_COOKIE="wq-auth-next";
const RESET_COOKIE="wq-password-reset";
const SELECTED_VENUE_COOKIE="wq-selected-venue";
const STORAGE_SCOPE_COOKIE="wq-storage-scope";
const REMEMBER_ME_COOKIE="wq-remember-me";
const COOKIE_MAX_AGE=60*60*24*30;

function field(form:FormData,name:string){return String(form.get(name)??"").trim();}
function safeNext(value:string){
  if(!value.startsWith("/")||value.startsWith("//")||value.includes("\\"))return "/wrenque";
  if(value==="/venues"||value==="/wrenque"||value.startsWith("/invite?token="))return value;
  return "/wrenque";
}

function setRememberMePreference(cookieStore: Awaited<ReturnType<typeof cookies>>, rememberMe: boolean) {
  cookieStore.set(REMEMBER_ME_COOKIE, rememberMe ? "1" : "0", {
    ...secureHttpOnlyCookie,
    ...(rememberMe ? { maxAge: AUTH_SESSION_COOKIE_MAX_AGE_SECONDS } : {}),
  });
}

function expiryError(){return encodeURIComponent("That code is invalid or expired. Request a new code and try again.");}

async function issueDeviceChallenge(userId:string,email:string,next:string){
  const supabase=await createSupabaseServerClient();
  const code=newLoginCode();
  const hmac=hashLoginCode(userId,code);
  if(!hmac)throw new Error("Could not issue verification code.");
  const {data:challengeId,error}=await supabase.rpc("begin_device_login_challenge",{p_code_hmac_sha256:hmac});
  if(error||!challengeId)throw new Error("Could not issue verification code.");
  const cookieStore=await cookies();
  cookieStore.set(CHALLENGE_COOKIE,challengeId,{...secureHttpOnlyCookie,maxAge:600});
  cookieStore.set(AUTH_NEXT_COOKIE,safeNext(next),{...secureHttpOnlyCookie,maxAge:600});
  await sendDeviceVerificationEmail(email,code);
}

export async function loginAction(form:FormData){
  await assertSameOriginServerAction();
  const email=field(form,"email").toLowerCase();
  const password=String(form.get("password")??"");
  const next=safeNext(field(form,"next"));
  const rememberMe=form.get("rememberMe")==="on";
  const cookieStore=await cookies();
  setRememberMePreference(cookieStore,rememberMe);
  const supabase=await createSupabaseServerClient({rememberMe});
  const {error}=await supabase.auth.signInWithPassword({email,password});
  if(error){await supabase.auth.signOut({scope:"local"});cookieStore.delete(REMEMBER_ME_COOKIE);redirect(`/login?error=${encodeURIComponent("Email or password was not accepted")}`);}
  const {data:{user},error:userError}=await supabase.auth.getUser();
  if(userError||!user||!user.email_confirmed_at){await supabase.auth.signOut({scope:"local"});cookieStore.delete(REMEMBER_ME_COOKIE);redirect(`/login?error=${encodeURIComponent("Email or password was not accepted")}`);}
  const {data:profile,error:profileError}=await supabase.from("profiles").select("account_status").eq("user_id",user.id).maybeSingle();
  if(profileError||profile?.account_status!=="active"){await supabase.auth.signOut({scope:"local"});cookieStore.delete(REMEMBER_ME_COOKIE);redirect(`/login?error=${encodeURIComponent("Email or password was not accepted")}`);}
  const rawDevice=cookieStore.get(DEVICE_COOKIE)?.value??"";
  const verifier=hashTrustedDeviceCredential(rawDevice);
  if(verifier){
    const {data:registered,error:registerError}=await supabase.rpc("register_trusted_device_session",{p_device_key_sha256:verifier});
    if(!registerError&&registered){cookieStore.delete(CHALLENGE_COOKIE);cookieStore.delete(AUTH_NEXT_COOKIE);return continueAfterVerifiedLogin(next);}
  }
  try{await issueDeviceChallenge(user.id,user.email!,next);}
  catch{await supabase.auth.signOut({scope:"local"});cookieStore.delete(REMEMBER_ME_COOKIE);cookieStore.delete(CHALLENGE_COOKIE);redirect(`/login?error=${encodeURIComponent("We couldn’t send a sign-in code. Please wait briefly and try again.")}`);}
  redirect("/verify-device");
}

export async function resumeAuthenticatedSessionAction(form: FormData) {
  await assertSameOriginServerAction();
  const next = safeNext(field(form, "next"));
  await requireActiveAccount();
  return continueAfterAuthentication(next);
}

async function continueAfterVerifiedLogin(next:string):Promise<never>{
  return continueAfterAuthentication(next);
}

export async function resendDeviceCodeAction(){
  await assertSameOriginServerAction();
  const supabase=await createSupabaseServerClient();
  const {data:{user},error}=await supabase.auth.getUser();
  const cookieStore=await cookies();
  if(error||!user?.email||!cookieStore.get(CHALLENGE_COOKIE))redirect("/login?error=Please%20sign%20in%20again");
  try{await issueDeviceChallenge(user.id,user.email,safeNext(cookieStore.get(AUTH_NEXT_COOKIE)?.value??"/wrenque"));}
  catch{redirect(`/verify-device?error=${encodeURIComponent("Code resend is temporarily unavailable. Please wait and try again.")}`);}
  redirect("/verify-device?sent=1");
}

export async function verifyDeviceCodeAction(form:FormData){
  await assertSameOriginServerAction();
  const code=field(form,"code");
  if(!/^\d{6}$/.test(code))redirect(`/verify-device?error=${expiryError()}`);
  const supabase=await createSupabaseServerClient();
  const {data:{user},error:userError}=await supabase.auth.getUser();
  const cookieStore=await cookies();
  const challengeId=cookieStore.get(CHALLENGE_COOKIE)?.value;
  if(userError||!user||!challengeId)redirect("/login?error=Please%20sign%20in%20again");
  const hmac=hashLoginCode(user.id,code);
  if(!hmac)redirect(`/verify-device?error=${expiryError()}`);
  const remember=form.get("rememberDevice")==="on";
  const credential=remember?newTrustedDeviceCredential():null;
  const {data:verified,error}=await supabase.rpc("verify_device_login_challenge",{
    p_challenge_id:challengeId,
    p_code_hmac_sha256:hmac,
    p_remember_device_sha256:credential?.verifier??null,
  });
  if(error||verified!==true)redirect(`/verify-device?error=${expiryError()}`);
  if(credential)cookieStore.set(DEVICE_COOKIE,credential.token,{...secureHttpOnlyCookie,maxAge:COOKIE_MAX_AGE});
  else cookieStore.delete(DEVICE_COOKIE);
  const next=safeNext(cookieStore.get(AUTH_NEXT_COOKIE)?.value??"/wrenque");
  cookieStore.delete(CHALLENGE_COOKIE);cookieStore.delete(AUTH_NEXT_COOKIE);
  return continueAfterVerifiedLogin(next);
}

export async function switchAccountAction(){
  await assertSameOriginServerAction();
  const cookieStore=await cookies();
  const supabase=await createSupabaseServerClient();
  const {data:{user}}=await supabase.auth.getUser();
  const challengeId=cookieStore.get(CHALLENGE_COOKIE)?.value;
  if(user&&challengeId){
    const {error}=await supabase.rpc("cancel_device_login_challenge",{p_challenge_id:challengeId});
    if(error){
      await supabase.auth.signOut({scope:"local"});
      cookieStore.delete(CHALLENGE_COOKIE);cookieStore.delete(AUTH_NEXT_COOKIE);cookieStore.delete(REMEMBER_ME_COOKIE);
      cookieStore.delete(DEVICE_COOKIE);cookieStore.delete(SELECTED_VENUE_COOKIE);cookieStore.delete(STORAGE_SCOPE_COOKIE);
      redirect(`/login?error=${encodeURIComponent("We couldn’t finish switching accounts. Please sign in again.")}`);
    }
  }
  await supabase.auth.signOut({scope:"local"});
  cookieStore.delete(CHALLENGE_COOKIE);cookieStore.delete(AUTH_NEXT_COOKIE);cookieStore.delete(REMEMBER_ME_COOKIE);
  cookieStore.delete(DEVICE_COOKIE);cookieStore.delete(SELECTED_VENUE_COOKIE);cookieStore.delete(STORAGE_SCOPE_COOKIE);
  redirect("/login?accountSwitch=1");
}

export async function logoutAction(){
  await assertSameOriginServerAction();
  const supabase=await createSupabaseServerClient();
  const {data:{user}}=await supabase.auth.getUser();
  const cookieStore=await cookies();
  let revocationFailed=false;
  if(user){
    const venueId=cookieStore.get(SELECTED_VENUE_COOKIE)?.value;
    if(venueId&&process.env.WRENQUE_CONTROLLER_ENFORCEMENT_ENABLED==="true"&&process.env.WRENQUE_SERVER_PERSISTENCE_ENABLED==="true"){
      try{
        const account=await requireVenueAdmin(venueId);
        const {data:status,error:statusError}=await account.supabase.rpc("venue_controller_status",{p_venue_id:venueId});
        if(statusError)revocationFailed=true;
        else if(status?.status==="owned"&&Number.isSafeInteger(Number(status?.generation))){
          const {data:released,error:releaseError}=await account.supabase.rpc("release_venue_controller",{p_venue_id:venueId,p_generation:Number(status.generation)});
          if(releaseError||released!==true)revocationFailed=true;
        }
      }catch{revocationFailed=true;}
    }
    const {error}=await supabase.rpc("revoke_current_auth_session");
    revocationFailed=revocationFailed||Boolean(error);
  }
  const {error:signOutError}=await supabase.auth.signOut({scope:revocationFailed?"global":"local"});
  revocationFailed=revocationFailed||Boolean(signOutError);
  cookieStore.delete(CHALLENGE_COOKIE);cookieStore.delete(AUTH_NEXT_COOKIE);cookieStore.delete(REMEMBER_ME_COOKIE);
  cookieStore.delete(SELECTED_VENUE_COOKIE);cookieStore.delete(STORAGE_SCOPE_COOKIE);
  redirect(revocationFailed?"/login?logoutWarning=1":"/login?loggedOut=1");
}

export async function revokeTrustedDeviceAction(form:FormData){
  await assertSameOriginServerAction();
  await requireActiveAccount();
  const deviceId=field(form,"deviceId");
  const supabase=await createSupabaseServerClient();
  const {error:authError}=await supabase.auth.getUser();
  if(authError)redirect("/login");
  const {error}=await supabase.rpc("revoke_trusted_device",{p_device_id:deviceId});
  if(error)redirect(`/account/security?error=${encodeURIComponent("Device could not be revoked")}`);
  const cookieStore=await cookies();
  const currentHash=hashTrustedDeviceCredential(cookieStore.get(DEVICE_COOKIE)?.value??"");
  if(currentHash){
    const {data:userData}=await supabase.auth.getUser();
    if(userData.user){
      const {data:device}=await supabase.from("trusted_devices").select("id").eq("user_id",userData.user.id).eq("device_key_sha256",currentHash).maybeSingle();
      if(device?.id===deviceId){cookieStore.delete(DEVICE_COOKIE);cookieStore.delete(SELECTED_VENUE_COOKIE);cookieStore.delete(STORAGE_SCOPE_COOKIE);await supabase.rpc("revoke_current_auth_session");await supabase.auth.signOut({scope:"local"});redirect("/login?deviceRevoked=1");}
    }
  }
  redirect("/account/security?revoked=1");
}

export async function forgotPasswordAction(form:FormData){
  await assertSameOriginServerAction();
  const email=field(form,"email").toLowerCase();
  try{
    const supabase=await createSupabaseServerClient();
    const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:`${canonicalAppBaseUrl()}/auth/callback?next=%2Freset-password`});
    if(error)console.warn("Password recovery request could not be completed.");
  }catch{
    // Keep the response generic to avoid disclosing account existence or provider state.
  }
  redirect("/forgot-password?sent=1");
}

export async function resetPasswordAction(form:FormData){
  await assertSameOriginServerAction();
  const password=String(form.get("password")??"");
  const passwordError=passwordPolicyError(password);
  if(passwordError)redirect(`/reset-password?error=${encodeURIComponent(passwordError==="too-long"?"Password must be 72 bytes or less to meet the authentication provider's limit.":passwordError==="too-short"?"Choose a password with at least 15 characters.":"Choose a password that is not commonly used.")}`);
  const cookieStore=await cookies();
  if(cookieStore.get(RESET_COOKIE)?.value!=="verified")redirect("/forgot-password?sent=1");
  const supabase=await createSupabaseServerClient();
  const {data:{user},error:userError}=await supabase.auth.getUser();
  if(userError||!user)redirect("/forgot-password?sent=1");
  const {error:revokeError}=await supabase.rpc("revoke_sessions_after_password_reset");
  if(revokeError){
    await supabase.auth.signOut({scope:"global"});
    cookieStore.delete(DEVICE_COOKIE);cookieStore.delete(RESET_COOKIE);cookieStore.delete(SELECTED_VENUE_COOKIE);cookieStore.delete(STORAGE_SCOPE_COOKIE);
    redirect(`/login?error=${encodeURIComponent("Security cleanup could not be confirmed. Sign in again and request a new reset link if needed.")}`);
  }
  const {error:updateError}=await supabase.auth.updateUser({password});
  if(updateError){
    await supabase.auth.signOut({scope:"global"});
    cookieStore.delete(DEVICE_COOKIE);cookieStore.delete(RESET_COOKIE);cookieStore.delete(SELECTED_VENUE_COOKIE);cookieStore.delete(STORAGE_SCOPE_COOKIE);
    redirect(`/login?error=${encodeURIComponent("Sessions and trusted devices were revoked, but the password was not changed. Request a new reset link and try again.")}`);
  }
  const {error:auditError}=await supabase.rpc("record_password_reset_completed");
  if(auditError){
    await supabase.auth.signOut({scope:"global"});
    cookieStore.delete(DEVICE_COOKIE);cookieStore.delete(RESET_COOKIE);cookieStore.delete(SELECTED_VENUE_COOKIE);cookieStore.delete(STORAGE_SCOPE_COOKIE);
    redirect(`/login?error=${encodeURIComponent("Password changed and prior sessions were revoked. Sign in again; recovery audit confirmation was unavailable.")}`);
  }
  const {error:signOutError}=await supabase.auth.signOut({scope:"global"});
  cookieStore.delete(DEVICE_COOKIE);cookieStore.delete(CHALLENGE_COOKIE);cookieStore.delete(AUTH_NEXT_COOKIE);cookieStore.delete(RESET_COOKIE);cookieStore.delete(SELECTED_VENUE_COOKIE);cookieStore.delete(STORAGE_SCOPE_COOKIE);
  if(signOutError)redirect(`/login?error=${encodeURIComponent("Password changed and Wrenque sessions were revoked. Sign in again.")}`);
  redirect("/login?passwordReset=1");
}

