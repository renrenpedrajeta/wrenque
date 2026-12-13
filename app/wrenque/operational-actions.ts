"use server";

import { cookies } from "next/headers";
import { assertSameOriginServerAction } from "@/app/wrenque/server/request-security";
import { requireVenueAdmin } from "@/app/wrenque/server/venue-access";
import { analyzeMigrationSnapshot } from "@/app/wrenque/lib/operational-migration";

const SERVER_GATE = process.env.NEXT_PUBLIC_WRENQUE_SERVER_PERSISTENCE === "enabled" &&
  process.env.WRENQUE_SERVER_PERSISTENCE_ENABLED === "true" &&
  process.env.WRENQUE_CONTROLLER_ENFORCEMENT_ENABLED === "true";

export async function persistVenueOperationalState(
  venueId: string,
  snapshot: unknown,
  expectedVersion: number,
  idempotencyKey: string,
  operationType: string,
  controllerGeneration: number,
) {
  await assertSameOriginServerAction();
  if (!SERVER_GATE) return { ok: false as const, state: "unauthorized" as const, message: "Server persistence is not enabled for this environment." };
  try {
    const cookieStore = await cookies();
    if (cookieStore.get("wq-selected-venue")?.value !== venueId) return { ok: false as const, state: "unauthorized" as const, message: "Selected venue context changed." };
    const account = await requireVenueAdmin(venueId);
    const validation = analyzeMigrationSnapshot(snapshot);
    if (!validation.ok) return { ok: false as const, state: "error" as const, message: "Operational snapshot failed server validation." };
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || !Number.isSafeInteger(controllerGeneration) || controllerGeneration < 1) {
      return { ok: false as const, state: "error" as const, message: "State version or controller generation is invalid." };
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
      return { ok: false as const, state: "error" as const, message: "An operation idempotency key is required." };
    }
    // Older venue databases can save snapshots without the tournament archive guard.
    // Only the migration that installs the guard provides the termination RPC.
    const saveAction = operationType === "round_robin_end" ? "end_venue_tournament" : "save_venue_operational_state";
    const { data, error } = await account.supabase.rpc(saveAction, {
      p_venue_id: venueId,
      p_expected_version: expectedVersion,
      p_idempotency_key: idempotencyKey,
      p_operation_type: operationType,
      p_snapshot: validation.snapshot,
      p_controller_generation: controllerGeneration,
    });
    if (error) {
      const detail = error.message.toLowerCase();
      const state = detail.includes("version") || detail.includes("conflict") ? "conflict" as const
        : detail.includes("controller") || detail.includes("venue") || detail.includes("authorization") ? "unauthorized" as const
          : "error" as const;
      return { ok: false as const, state, message: state === "conflict" ? "The server state changed. Reload before continuing." : state === "unauthorized" ? "Venue control or permission is no longer valid." : "The server rejected this change." };
    }
    const savedVersion = Number(data);
    if (!Number.isSafeInteger(savedVersion) || savedVersion <= expectedVersion) return { ok: false as const, state: "conflict" as const, message: "The server returned an invalid state revision." };
    return { ok: true as const, version: savedVersion };
  } catch (error) {
    const detail = error instanceof Error ? error.message.toLowerCase() : "";
    const state = error instanceof TypeError || detail.includes("network") || detail.includes("fetch") ? "offline" as const
      : detail.includes("unauthorized") || detail.includes("access") || detail.includes("session") || detail.includes("controller") || detail.includes("authentication") || detail.includes("membership") || detail.includes("device")
        ? "unauthorized" as const : "error" as const;
    return { ok: false as const, state, message: state === "offline" ? "The server could not be reached." : state === "unauthorized" ? "Venue control or permission is no longer valid." : "The server could not safely save this change." };
  }
}
