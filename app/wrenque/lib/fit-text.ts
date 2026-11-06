/* Pure single-line text fitting used by the FitText component.
   Given a way to measure the rendered width of the text at a candidate font
   size, it finds the largest size (in px) that keeps the text on one line
   inside the available width. If even the smallest size overflows, it reports
   that the caller should fall back to wrapping. Kept free of DOM access so it
   can be unit tested with a synthetic measure function. */

export type FitResult = {
  size: number;
  wrapped: boolean;
};

export function fitFontSize(
  measure: (size: number) => number,
  available: number,
  minFontSize: number,
  maxFontSize: number,
  tolerance = 1,
): FitResult {
  if (available <= 0) return { size: maxFontSize, wrapped: false };

  if (measure(maxFontSize) <= available + tolerance) {
    return { size: maxFontSize, wrapped: false };
  }

  if (measure(minFontSize) > available + tolerance) {
    return { size: minFontSize, wrapped: true };
  }

  let low = minFontSize;
  let high = maxFontSize;
  while (high - low > 0.5) {
    const mid = (low + high) / 2;
    if (measure(mid) <= available + tolerance) {
      low = mid;
    } else {
      high = mid;
    }
  }

  return { size: low, wrapped: false };
}
