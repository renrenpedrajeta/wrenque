import "server-only";

import { createSupabaseServiceClient } from "@/app/wrenque/server/admin-clients";
import { createPlayerSupabaseServerClient } from "@/app/wrenque/server/supabase";

export async function getActivePlayer() {
  const auth = await createPlayerSupabaseServerClient();
  const { data: { user }, error } = await auth.auth.getUser();
  if (error || !user || !user.email_confirmed_at) return null;
  const service = createSupabaseServiceClient();
  const { data: account, error: accountError } = await service.from("player_accounts")
    .select("account_status").eq("user_id", user.id).maybeSingle();
  if (accountError || account?.account_status !== "active") return null;
  return { id: user.id, email: user.email ?? "" };
}
