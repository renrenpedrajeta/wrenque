import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/app/wrenque/server/supabase";
import { canonicalAppBaseUrl, secureHttpOnlyCookie } from "@/app/wrenque/server/request-security";

export const dynamic="force-dynamic";

export async function GET(request:Request){
  const incoming=new URL(request.url);
  const base=canonicalAppBaseUrl();
  const code=incoming.searchParams.get("code");
  const tokenHash=incoming.searchParams.get("token_hash");
  const type=incoming.searchParams.get("type");
  if((!code&&!(tokenHash&&type==="recovery"))||incoming.searchParams.get("next")!=="/reset-password"){
    return NextResponse.redirect(new URL("/forgot-password?sent=1",base));
  }
  const supabase=await createSupabaseServerClient();
  const result=code
    ? await supabase.auth.exchangeCodeForSession(code)
    : await supabase.auth.verifyOtp({token_hash:tokenHash!,type:"recovery"});
  if(result.error){
    return NextResponse.redirect(new URL("/forgot-password?sent=1",base));
  }
  const {data:{user},error}=await supabase.auth.getUser();
  if(error||!user)return NextResponse.redirect(new URL("/forgot-password?sent=1",base));
  const cookieStore=await cookies();
  cookieStore.set("wq-password-reset","verified",{...secureHttpOnlyCookie,maxAge:30*60});
  return NextResponse.redirect(new URL("/reset-password",base));
}
