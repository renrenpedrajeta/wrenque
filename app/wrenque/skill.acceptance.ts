/* ==========================================================================
   ACCEPTANCE SUITE - Player skill levels (admin presentation) + display privacy.

   Covers six-tier presentation and legacy 1-5 compatibility, plus a guard
   that the player-facing display payload never
   carries skill information:

     * 1 -> Beginner, 2 -> Novice, 3 -> Lower Intermediate, 4-5 -> Advanced.
     * Each tier has its specified color and a canonical level that round-trips.
     * Badge classes are stable and unique per tier.
     * buildDisplayGames exposes only id/number/label/teamA/teamB - no skill.

   Run with `npm run test:skill`.
   ========================================================================== */

import { buildDisplayGames } from "@/app/wrenque/lib/display";
import {
  SKILL_TIERS,
  baseStrengthForSkill,
  skillLabel,
  skillOrderValue,
  skillTierFor,
  skillToneClass,
} from "@/app/wrenque/lib/skill";
import type { AppState, Session } from "@/app/wrenque/lib/store";

type Case = { name: string; fn: () => void };

const cases: Case[] = [];
let failures = 0;

function check(name: string, fn: () => void) {
  cases.push({ name, fn });
}

function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

/* ---- Mapping ------------------------------------------------------------- */

check("legacy 1-5 ratings retain a safe, explicit display mapping", () => {
  assert(skillTierFor(1) === "beginner", "1 maps to beginner");
  assert(skillTierFor(2) === "novice", "2 maps to novice");
  assert(skillTierFor(3) === "lower-intermediate", "3 maps to lower intermediate");
  assert(skillTierFor(4) === "advanced", "4 maps to advanced");
  assert(skillTierFor(5) === "advanced", "5 maps to advanced");
});

check("tier labels read exactly as specified", () => {
  assert(skillLabel(1) === "Beginner", "level 1");
  assert(skillLabel(2) === "Novice", "level 2");
  assert(skillLabel(3) === "Lower Intermediate", "legacy level 3");
  assert(skillLabel(4) === "Advanced", "level 4");
  assert(skillLabel(5) === "Advanced", "level 5");
});

/* ---- Tier definitions ---------------------------------------------------- */

check("all six tiers have the specified labels and exact colors", () => {
  assert(SKILL_TIERS.length === 6, "six tiers");
  const expected: [string, string, string][] = [
    ["beginner", "Beginner", "#F2E3A0"],
    ["novice", "Novice", "#B8D8B8"],
    ["high-novice", "High Novice", "#AFCBE8"],
    ["lower-intermediate", "Lower Intermediate", "#B99A82"],
    ["advanced-intermediate", "Advanced Intermediate", "#34383F"],
    ["advanced", "Advanced", "#E8A0A0"],
  ];
  SKILL_TIERS.forEach((tier, index) => {
    const [id, label, color] = expected[index]!;
    assert(tier.id === id, "tier id");
    assert(tier.label === label, "tier label");
    assert(tier.color === color, "tier color");
  });
});

check("each tier's canonical level round-trips back to its tier", () => {
  for (const tier of SKILL_TIERS) {
    assert(skillTierFor(tier.level) === tier.id, "canonical level round-trips");
  }
});

check("badge classes and strength values follow all six ordered tiers", () => {
  assert(skillToneClass("beginner") === "wq-skill wq-skill-beginner", "beginner class");
  const distinct = new Set(
    SKILL_TIERS.map((tier) => skillToneClass(tier.level)),
  );
  assert(distinct.size === 6, "each tier has a distinct class");
  const strengths = SKILL_TIERS.map((tier) => baseStrengthForSkill(tier.level));
  assert(strengths.every((value, index) => index === 0 || value > strengths[index - 1]!), "new levels increase strength in order");
  assert(baseStrengthForSkill(4) === 4.5 && baseStrengthForSkill(5) === 4.5, "legacy advanced estimates are preserved");
  assert(skillOrderValue(5) === 5 && skillOrderValue("advanced") === 6, "legacy and new ranking skill values are ordered");
});

/* ---- Display privacy ------------------------------------------------------ */

check("player-facing display payload carries no skill information", () => {
  const iso = "2026-10-01T00:00:00.000Z";
  const state: AppState = {
    players: [
      { id: "a1", name: "Ana", skillLevel: 5, createdAt: iso },
      { id: "a2", name: "Ben", skillLevel: 1, createdAt: iso },
      { id: "b1", name: "Cleo", skillLevel: 3, createdAt: iso },
      { id: "b2", name: "Dev", skillLevel: 4, createdAt: iso },
    ],
    sessions: [],
    activeSessionId: "s1",
  };
  const session: Session = {
    id: "s1",
    name: "Open Play",
    format: "Doubles",
    courtCount: 2,
    playerIds: ["a1", "a2", "b1", "b2"],
    waitingQueue: [],
    createdAt: iso,
    status: "active",
    matches: [],
    queuedGames: [
      { id: "q1", sessionId: "s1", teamA: ["a1", "a2"], teamB: ["b1", "b2"], createdAt: iso },
    ],
  };

  const games = buildDisplayGames(state, session);
  assert(games.length === 1, "one queued game");

  const keys = Object.keys(games[0]!).sort();
  assert(
    JSON.stringify(keys) === JSON.stringify(["id", "label", "number", "teamA", "teamB"]),
    "display games expose only id/number/label/teamA/teamB",
  );

  const serialized = JSON.stringify(games).toLowerCase();
  assert(!serialized.includes("skill"), "no skill field anywhere in the payload");
  assert(!serialized.includes("/5"), "no numeric x/5 rating");
  assert(!serialized.includes("beginner"), "no beginner label");
  assert(!serialized.includes("intermediate"), "no intermediate label");
  assert(!serialized.includes("advanced"), "no advanced label");
});

/* ---- Runner --------------------------------------------------------------- */

for (const test of cases) {
  try {
    test.fn();
    console.log(`PASS  ${test.name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL  ${test.name}`);
    console.error(`      ${error instanceof Error ? error.message : String(error)}`);
  }
}

console.log(
  `\n=== WrenQue skill-level acceptance ===\nPassed ${cases.length - failures}/${cases.length}`,
);
if (failures > 0) process.exitCode = 1;
