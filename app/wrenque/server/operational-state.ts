import "server-only";

import { requireVenueAdmin } from "@/app/wrenque/server/venue-access";
import type { AppState } from "@/app/wrenque/lib/store";

export type VenueOperationalState = {
  schemaVersion: number;
  version: number;
  snapshot: AppState | null;
};

export async function readVenueOperationalState(venueId: string): Promise<VenueOperationalState> {
  const { supabase } = await requireVenueAdmin(venueId);
  const { data, error } = await supabase.from("venue_operational_state")
    .select("state_schema_version,state_version,snapshot")
    .eq("venue_id", venueId).maybeSingle();
  if (error) throw new Error("Authoritative venue state could not be loaded.");
  if (!data) return { schemaVersion: 1, version: 0, snapshot: null };
  if (data.state_schema_version !== 1) throw new Error("The saved venue state uses an unsupported schema version and cannot be safely loaded.");
  return {
    schemaVersion: data.state_schema_version,
    version: Number(data.state_version),
    snapshot: data.snapshot as AppState,
  };
}
