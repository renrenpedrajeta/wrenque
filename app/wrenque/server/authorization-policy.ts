export type VenueMembershipClaim = {
  user_id: string;
  venue_id: string;
  role: string;
  membership_status: string;
};

/** A requested venue ID is only a selector. Access requires a database row
 * matching the verified account, the exact venue, the active status, and the
 * V1 Venue Admin role. Staff remains a reserved, non-operational role. */
export function isVenueAdminMembership(
  membership: VenueMembershipClaim | null | undefined,
  verifiedUserId: string,
  requestedVenueId: string,
): boolean {
  return Boolean(
    membership &&
      membership.user_id === verifiedUserId &&
      membership.venue_id === requestedVenueId &&
      membership.role === "venue_admin" &&
      membership.membership_status === "active",
  );
}
