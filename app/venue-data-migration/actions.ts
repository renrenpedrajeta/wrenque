"use server";

import { cookies } from "next/headers";
import { assertSameOriginServerAction } from "@/app/wrenque/server/request-security";
import { requireVenueAdmin } from "@/app/wrenque/server/venue-access";
import { analyzeMigrationSnapshot, mergeMigrationSnapshots } from "@/app/wrenque/lib/operational-migration";

export type MigrationActionState = { error?: string; issues?: string[]; success?: string };

export async function migrateLocalStorageAction(_previous: MigrationActionState, formData: FormData): Promise<MigrationActionState> {
  await assertSameOriginServerAction();
  if (process.env.WRENQUE_CONTROLLER_ENFORCEMENT_ENABLED !== "true" || process.env.WRENQUE_SERVER_PERSISTENCE_ENABLED !== "true") {
    return { error: "Server migration is release-gated until controller enforcement and server persistence are verified." };
  }
  const venueId = String(formData.get("venueId") ?? "");
  const cookieStore = await cookies();
  if (cookieStore.get("wq-selected-venue")?.value !== venueId) return { error: "Select this venue before migration." };
  let account;
  try { account = await requireVenueAdmin(venueId); }
  catch { return { error: "Venue Admin access could not be verified." }; }
  if (formData.get("backupConfirmed") !== "on") return { error: "Download the original-data backup before importing." };
  const sourceMode = String(formData.get("sourceMode") ?? "");
  if (sourceMode !== "scoped" && sourceMode !== "legacy") return { error: "Choose which local dataset belongs to this venue." };
  if (sourceMode === "legacy" && formData.get("confirmLegacy") !== "on") return { error: "Unscoped pre-account data is ambiguous. Confirm it belongs to this venue before importing." };
  const rawSnapshot = String(formData.get("snapshot") ?? "");
  if (!rawSnapshot || Buffer.byteLength(rawSnapshot, "utf8") > 3_500_000) return { error: "Snapshot is empty or exceeds the 3.5 MB safe upload limit. Keep the downloaded backup and request a reviewed import path." };
  let source: unknown;
  try { source = JSON.parse(rawSnapshot); } catch { return { error: "Local browser data is malformed and needs manual review." }; }
  const sourceValidation = analyzeMigrationSnapshot(source);
  if (!sourceValidation.ok) return { error: "Local data needs manual review before migration.", issues: sourceValidation.issues };
  const { data: captured, error: captureError } = await account.supabase.rpc("capture_local_wrenque_backup", {
    p_venue_id: venueId,
    p_snapshot: sourceValidation.snapshot,
  });
  const batch = Array.isArray(captured) ? captured[0] : captured;
  if (captureError || !batch?.batch_id) return { error: "The immutable server backup could not be recorded." };

  const [currentResult, sessionsResult, legacyStateResult, legacyOpsResult] = await Promise.all([
    account.supabase.from("venue_operational_state").select("state_version,snapshot").eq("venue_id", venueId).maybeSingle(),
    account.supabase.from("venue_live_sessions").select("id", { count: "exact", head: true }).eq("venue_id", venueId),
    account.supabase.from("venue_live_state").select("live_session_id", { count: "exact", head: true }).eq("venue_id", venueId),
    account.supabase.from("venue_live_operations").select("operation_id", { count: "exact", head: true }).eq("venue_id", venueId),
  ]);
  if (currentResult.error || sessionsResult.error || legacyStateResult.error || legacyOpsResult.error) return { error: "Current server data could not be reviewed; no import was attempted.", success: `Backup ${batch.source_sha256} is stored as ${batch.batch_id}.` };
  const current = currentResult.data;
  const serverSnapshot = current?.snapshot as typeof sourceValidation.snapshot | undefined;
  const expectedVersion = Number(current?.state_version ?? 0);
  const confirmExisting = formData.get("confirmExisting") === "on";
  const existingServerData = Boolean(current || sessionsResult.count || legacyStateResult.count || legacyOpsResult.count);
  if (existingServerData && !confirmExisting) return { error: "Existing server data requires explicit confirmation before import.", success: `Backup ${batch.source_sha256} is stored as ${batch.batch_id}.` };
  const merged = mergeMigrationSnapshots(serverSnapshot ?? null, sourceValidation.snapshot);
  if (!merged.ok) return { error: "Conflicting or ambiguous records were found. Resolve them before importing.", issues: merged.issues, success: `Backup ${batch.source_sha256} is stored as ${batch.batch_id}.` };
  const idempotencyKey = String(formData.get("idempotencyKey") ?? "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idempotencyKey)) return { error: "Migration operation key is invalid." };
  const { data: importedVersion, error: importError } = await account.supabase.rpc("import_local_wrenque_backup", {
    p_batch_id: batch.batch_id,
    p_expected_version: expectedVersion,
    p_confirm_existing: confirmExisting,
    p_idempotency_key: idempotencyKey,
    p_merged_snapshot: merged.snapshot,
  });
  if (importError) return { error: importError.message.includes("changed after review") ? "Server data changed during review. Reload this page and review again." : "Migration was rejected safely; the local copy and backup are preserved." };
  return { success: `Import completed at server state version ${Number(importedVersion)}. Local browser records were preserved. Backup SHA-256: ${batch.source_sha256}.` };
}
