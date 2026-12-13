const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function storageKeyForVenue(key: string, venueId: string | null): string {
  if (!UUID.test(venueId ?? "") || !key.startsWith("wq.")) return key;
  return `wq.venue.${venueId!.toLowerCase()}.${key.slice(3)}`;
}
