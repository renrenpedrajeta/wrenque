"use client";

import { useEffect, useRef } from "react";
import {
  cameraShutterConfig,
  type ShutterPhase,
  type ShutterSettings,
} from "./shutter-config";

const blades = Array.from(
  { length: cameraShutterConfig.bladeCount },
  (_, i) => i,
);
const ease = (value: number) => value * value * (3 - 2 * value);

// One octagon edge and its two extended tangents bound each blade. Rotating
// copies share their seam exactly; their inner vertices converge at the origin.
function bladePath(aperture: number) {
  const angle = (2 * Math.PI) / blades.length;
  const r = aperture * 165;
  const x = r * Math.cos(angle),
    y = r * Math.sin(angle);
  const dx = 400 * Math.sin(angle / 2),
    dy = 400 * Math.cos(angle / 2);
  return `M ${r} 0 L ${x} ${y} l ${-dx} ${dy} L ${r + dx} ${dy} Z`;
}

type Props = {
  settings: ShutterSettings;
  onCapture: () => void;
  onFinish: () => void;
};

export function CameraShutter({ settings, onCapture, onFinish }: Props) {
  const overlay = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = overlay.current!;
    const stage = root.parentElement!;
    const paths = root.querySelectorAll<SVGPathElement>(".blade");
    const gradients = root.querySelectorAll("linearGradient");
    const rotor = root.querySelector<SVGGElement>(".rotor")!;
    const focus = root.querySelector<HTMLElement>(".focus")!;
    const flash = root.querySelector<HTMLElement>(".flash")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let light = reduced.matches || !settings.enabled;
    let phase: ShutterPhase = "IDLE";
    let request = 0,
      elapsed = 0,
      previous = performance.now(),
      slowFrames = 0;
    let captured = false;
    let fallbackStart: number | undefined;
    const focusEnd = settings.autofocus ? settings.focusMs : 0;
    const closedAt = focusEnd + settings.baseCloseMs / settings.speed;
    const opensAt = closedAt + settings.captureMs;
    const endsAt = opensAt + settings.baseOpenMs / settings.speed;

    function enter(next: ShutterPhase) {
      if (phase === next) return;
      phase = next;
      root.dataset.phase = next;
    }
    function draw(open: number) {
      const d = bladePath(open);
      paths.forEach((path) => path.setAttribute("d", d));
      gradients.forEach((gradient) =>
        gradient.setAttribute(
          "gradientTransform",
          `translate(${open * 165} 0)`,
        ),
      );
      rotor.setAttribute("transform", `rotate(${-19 + open * 36})`);
    }
    function capture() {
      if (!captured) {
        captured = true;
        onCapture();
      }
    }
    function tick(now: number) {
      try {
        const delta = Math.max(0, now - previous);
        previous = now;
        if (document.hidden) return;
        if (delta > 55) slowFrames++;
        else slowFrames = 0;
        if (slowFrames >= 4 || reduced.matches) light = true;
        elapsed += delta;
        if (light) {
          fallbackStart ??= elapsed;
          const progress = Math.min(1, (elapsed - fallbackStart) / 180);
          root.dataset.light = "true";
          stage.style.removeProperty("--focus-blur");
          root.style.opacity = String(1 - Math.abs(2 * progress - 1));
          if (progress >= 0.5) {
            enter("CAPTURE");
            capture();
          }
          if (progress === 1) {
            enter("COMPLETE");
            onFinish();
          } else {
            request = requestAnimationFrame(tick);
          }
          return;
        }
        if (elapsed < focusEnd) {
          enter("FOCUSING");
          const p = elapsed / focusEnd;
          focus.style.transform = `scale(${1.18 - 0.25 * ease(p)})`;
          focus.style.color = p > 0.64 ? "#00dcc0" : "#6000cb";
          focus.style.opacity = String(Math.min(p * 8, 1, (1 - p) * 8));
          stage.style.setProperty(
            "--focus-blur",
            `${Math.sin(Math.PI * p) * settings.focusBlurPx}px`,
          );
        } else {
          stage.style.removeProperty("--focus-blur");
          focus.style.opacity = "0";
          if (elapsed < closedAt) {
            enter("CLOSING");
            draw(1 - ease((elapsed - focusEnd) / (closedAt - focusEnd)));
          } else if (!captured || elapsed < opensAt) {
            enter("CAPTURE");
            if (!captured) elapsed = closedAt; // Always paint a fully closed frame before opening.
            draw(0);
            flash.style.opacity = settings.flash ? ".13" : "0";
            capture();
          } else if (elapsed < endsAt) {
            enter("OPENING");
            const ms = elapsed - opensAt;
            draw(ease(ms / (endsAt - opensAt)));
            flash.style.opacity = String(
              settings.flash
                ? 0.13 * Math.max(0, 1 - ms / settings.flashFadeMs)
                : 0,
            );
          } else {
            enter("COMPLETE");
            onFinish();
            return;
          }
        }
        request = requestAnimationFrame(tick);
      } catch (error) {
        console.error("Queue display shutter interrupted", error);
        onFinish();
      }
    }
    function visibility() {
      cancelAnimationFrame(request);
      previous = performance.now();
      if (!document.hidden) request = requestAnimationFrame(tick);
    }
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      cancelAnimationFrame(request);
      document.removeEventListener("visibilitychange", visibility);
      stage.style.removeProperty("--focus-blur");
    };
  }, [settings, onCapture, onFinish]);

  return (
    <div className="shutter" ref={overlay} aria-hidden="true">
      <div className="focus">
        <i />
        <i />
        <i />
        <i />
      </div>
      <svg viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid slice">
        <defs>
          {blades.map((i) => (
            <linearGradient
              key={i}
              id={`blade-${i}`}
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1="0"
              x2="-85"
              y2="35"
            >
              <stop stopColor="#160920" />
              <stop offset=".035" stopColor="#241432" />
              <stop offset=".17" stopColor="#33184d" />
              <stop offset=".74" stopColor={i % 2 ? "#542d82" : "#492873"} />
              <stop offset="1" stopColor="#442268" />
            </linearGradient>
          ))}
        </defs>
        <g className="rotor">
          {blades.map((i) => (
            <path
              key={i}
              className="blade"
              d={bladePath(1)}
              transform={`rotate(${45 * i})`}
              fill={`url(#blade-${i})`}
              stroke="#59357a"
              strokeWidth=".25"
              strokeLinejoin="round"
            />
          ))}
        </g>
      </svg>
      <div className="flash" />
    </div>
  );
}
