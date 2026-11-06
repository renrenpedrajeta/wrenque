"use client";

import { useLayoutEffect, useRef } from "react";

import { fitFontSize } from "@/app/wrenque/lib/fit-text";

/* Renders a single line of text that shrinks its font size enough to fit the
   width it is given, without ever truncating or overflowing. If the text is so
   long that even the minimum size cannot fit on one line, it wraps instead.

   The element is a full-width block, so its own clientWidth is the available
   width. Text width is measured with a Range (single line forced by
   `white-space: nowrap`) so no hidden overflow is needed — glyphs are never
   clipped vertically. A ResizeObserver re-fits whenever the width changes.
   The initial/inline style wraps, so server rendering never overflows either. */
export default function FitText({
  text,
  className,
  maxFontSize,
  minFontSize,
}: {
  text: string;
  className?: string;
  maxFontSize: number;
  minFontSize: number;
}) {
  const spanRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const node = spanRef.current;
    if (!node) return;

    let frame = 0;
    let range: Range | null = null;

    const measure = (size: number) => {
      node.style.fontSize = `${size}px`;
      node.style.whiteSpace = "nowrap";
      range ??= document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().width;
    };

    const fit = () => {
      frame = 0;
      const available = node.clientWidth;
      if (available <= 0) return;

      const result = fitFontSize(measure, available, minFontSize, maxFontSize);

      if (result.wrapped) {
        node.style.whiteSpace = "normal";
        node.style.overflowWrap = "anywhere";
      } else {
        node.style.whiteSpace = "nowrap";
        node.style.overflowWrap = "normal";
      }
      node.style.fontSize = `${result.size}px`;
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(fit);
    };

    fit();
    const observer = new ResizeObserver(schedule);
    observer.observe(node);
    document.fonts?.ready.then(schedule).catch(() => {});

    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [text, minFontSize, maxFontSize]);

  return (
    <span
      ref={spanRef}
      className={className}
      style={{
        display: "block",
        width: "100%",
        fontSize: `${maxFontSize}px`,
        whiteSpace: "normal",
        overflowWrap: "anywhere",
      }}
    >
      {text}
    </span>
  );
}
