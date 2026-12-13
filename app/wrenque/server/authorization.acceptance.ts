import { isVenueAdminMembership } from "@/app/wrenque/server/authorization-policy";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const venueA = "11111111-1111-4111-8111-111111111111";
const venueB = "22222222-2222-4222-8222-222222222222";
const userA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const userB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const membershipA = { user_id: userA, venue_id: venueA, role: "venue_admin", membership_status: "active" };

assert(isVenueAdminMembership(membershipA, userA, venueA), "active Venue A admin is allowed in Venue A");
assert(!isVenueAdminMembership(membershipA, userA, venueB), "Venue A admin is denied Venue B even when requesting its ID");
assert(!isVenueAdminMembership({ ...membershipA, user_id: userB }, userA, venueA), "a membership for another user grants no access");
assert(!isVenueAdminMembership({ ...membershipA, role: "staff" }, userA, venueA), "reserved Staff role grants no V1 operations");
assert(!isVenueAdminMembership({ ...membershipA, membership_status: "suspended" }, userA, venueA), "suspended membership grants no access");
assert(!isVenueAdminMembership(null, userA, venueA), "missing membership denies access");

console.log("PASS verified account + exact venue + active Venue Admin authorization rules");
