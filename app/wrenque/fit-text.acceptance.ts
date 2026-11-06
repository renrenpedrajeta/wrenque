/* ==========================================================================
   ACCEPTANCE SUITE — FitText single-line fitting.

   Covers `fitFontSize`, the pure core behind the FitText component used by the
   admin Game Queue and the player-facing display. Given a measure function for
   the rendered width of some text at a candidate font size, it must:

     * keep short text at the maximum size,
     * shrink long text just enough to fit on one line,
     * never exceed the available width (never truncate or overflow),
     * fall back to `wrapped: true` at the minimum size when no single line fits,
     * stay within the [min, max] bounds and be null-safe for zero width.

   DOM-free: a synthetic measure approximates glyph width, so it runs under Node
   like the other suites. Run with `npm run test:fit-text`.
   ========================================================================== */

import { fitFontSize } from "@/app/wrenque/lib/fit-text";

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

/* Approximate rendered width: ~0.6em per character. */
const GEOM = 0.6;
function measureFor(text: string) {
  return (size: number) => text.length * size * GEOM;
}

const MIN = 11;
const MAX = 40;

check("zero or negative width falls back to the maximum size", () => {
  const result = fitFontSize(measureFor("Ana"), 0, MIN, MAX);
  assert(result.size === MAX, "returns the maximum size");
  assert(result.wrapped === false, "does not wrap");
});

check("short names keep their maximum size", () => {
  const text = "Ana";
  const available = 400;
  assert(measureFor(text)(MAX) <= available, "precondition: even max fits");
  const result = fitFontSize(measureFor(text), available, MIN, MAX);
  assert(result.size === MAX, "short name is not shrunk");
  assert(result.wrapped === false, "does not wrap");
});

check("long names shrink just enough to fit on one line", () => {
  const text = "Alexandria Montgomery-Wren";
  const available = 260;
  const measure = measureFor(text);
  assert(measure(MAX) > available, "precondition: max overflows");
  assert(measure(MIN) <= available, "precondition: min fits");

  const result = fitFontSize(measure, available, MIN, MAX);
  assert(result.wrapped === false, "fits on one line");
  assert(result.size < MAX, "is shrunk below the maximum");
  assert(result.size >= MIN, "never goes below the minimum");
  assert(measure(result.size) <= available + 1, "the chosen size fits the width");
  assert(measure(result.size + 1) > available + 1, "no larger size would fit");
});

check("extremely long names fall back to wrapping at the minimum size", () => {
  const text =
    "Bartholomew Featherstonehaugh de la Cruz the Third of Wrenfieldshire";
  const available = 120;
  const measure = measureFor(text);
  assert(measure(MIN) > available, "precondition: even min overflows");

  const result = fitFontSize(measure, available, MIN, MAX);
  assert(result.wrapped === true, "reports wrapping");
  assert(result.size === MIN, "sits at the minimum readable size");
});

check("the chosen size is always within bounds and non-truncating", () => {
  const texts = ["", "A", "Ana", "Medium Length Name", "x".repeat(80)];
  for (const text of texts) {
    for (const available of [60, 140, 260, 600]) {
      const result = fitFontSize(measureFor(text), available, MIN, MAX);
      assert(result.size >= MIN && result.size <= MAX, `size in range for "${text}"`);
      if (!result.wrapped) {
        assert(
          measureFor(text)(result.size) <= available + 1,
          `non-wrapped text fits the width for "${text}" @ ${available}`,
        );
      }
    }
  }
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
  `\n=== WrenQue fit-text acceptance ===\nPassed ${cases.length - failures}/${cases.length}`,
);
if (failures > 0) process.exitCode = 1;
