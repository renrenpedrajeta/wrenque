import type { CSSProperties } from "react";

/* ==========================================================================
   WRENQUE — leaderboard screenshot themes.

   Five approved visual directions for the Rankings page screenshot. This file
   is the single source of truth for their colours and typography: the on-screen
   preview turns them into CSS custom properties (`leaderboardThemeVars`), and
   the canvas exporter (`lib/leaderboard-export.ts`) reads the very same values,
   so a theme can never change ranking data — only presentation.

   The font stacks are expressed as concrete families rather than the app's
   `var(--font-geist-*)` variables because the canvas 2D context cannot resolve
   CSS variables when drawing the exported image.
   ========================================================================== */

export type LeaderboardThemeId =
  | "clean"
  | "sporty"
  | "editorial"
  | "afternoon"
  | "night";

export type LeaderboardPalette = {
  /* Fill behind the board in the exported image. */
  backdrop: string;
  /* Board background and its alternating-row / header tint. */
  surface: string;
  surfaceAlt: string;
  /* Text in descending emphasis. */
  ink: string;
  inkSoft: string;
  inkMute: string;
  border: string;
  /* Theme action colour and its soft companion. */
  accent: string;
  accentSoft: string;
  /* Podium colours. */
  gold: string;
  silver: string;
  bronze: string;
};

export type LeaderboardTheme = {
  id: LeaderboardThemeId;
  name: string;
  blurb: string;
  palette: LeaderboardPalette;
  /* Rank-1 row treatment. */
  leader: { background: string; border: string };
  /* CSS background-image layered over `palette.surface` (gradients/texture). */
  surfaceImage: string;
  /* Concrete font stacks usable by both CSS and the canvas exporter. */
  titleFont: string;
  bodyFont: string;
  /* Three colours for the picker thumbnail. */
  swatch: [string, string, string];
};

const SANS =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SERIF = 'Georgia, "Iowan Old Style", "Times New Roman", serif';

export const LEADERBOARD_THEMES: LeaderboardTheme[] = [
  {
    id: "clean",
    name: "Clean & Modern",
    blurb: "Pastel, polished, professional",
    palette: {
      backdrop: "#eef0f7",
      surface: "#ffffff",
      surfaceAlt: "#f7f8fc",
      ink: "#1b2036",
      inkSoft: "#565d76",
      inkMute: "#8b91a6",
      border: "#e7e9f0",
      accent: "#6c4cf1",
      accentSoft: "#ede9fe",
      gold: "#e0a92e",
      silver: "#9aa3b2",
      bronze: "#c07c42",
    },
    leader: { background: "#f7f5ff", border: "#6c4cf1" },
    surfaceImage:
      "linear-gradient(180deg, rgba(108,76,241,0.06), rgba(255,255,255,0) 45%)",
    titleFont: SANS,
    bodyFont: SANS,
    swatch: ["#ffffff", "#6c4cf1", "#e0a92e"],
  },
  {
    id: "sporty",
    name: "Game / Sporty",
    blurb: "Dark, electric, competitive",
    palette: {
      backdrop: "#070d1c",
      surface: "#0f1729",
      surfaceAlt: "#131d33",
      ink: "#eaf1ff",
      inkSoft: "#a6b6da",
      inkMute: "#6d7fa3",
      border: "#22304d",
      accent: "#22d3ee",
      accentSoft: "#0e2b3a",
      gold: "#ffd24a",
      silver: "#c9d4e6",
      bronze: "#e0955a",
    },
    leader: { background: "#0e2b3a", border: "#22d3ee" },
    surfaceImage:
      "radial-gradient(120% 80% at 50% -10%, rgba(34,211,238,0.16), transparent 60%)",
    titleFont: SANS,
    bodyFont: SANS,
    swatch: ["#0f1729", "#22d3ee", "#ffd24a"],
  },
  {
    id: "editorial",
    name: "Creative / Editorial",
    blurb: "Warm paper, expressive type",
    palette: {
      backdrop: "#efe6d2",
      surface: "#fbf5e9",
      surfaceAlt: "#f5edda",
      ink: "#2e2820",
      inkSoft: "#6a604e",
      inkMute: "#9a8d75",
      border: "#e2d6ba",
      accent: "#bf5f3b",
      accentSoft: "#f3ddcf",
      gold: "#c98a2e",
      silver: "#9c9887",
      bronze: "#b07a4a",
    },
    leader: { background: "#f3e4cf", border: "#bf5f3b" },
    surfaceImage:
      "repeating-linear-gradient(135deg, rgba(120,90,50,0.05) 0 2px, transparent 2px 7px)",
    titleFont: SERIF,
    bodyFont: SERIF,
    swatch: ["#fbf5e9", "#bf5f3b", "#c98a2e"],
  },
  {
    id: "afternoon",
    name: "Afternoon",
    blurb: "Sunset warmth, peach & amber",
    palette: {
      backdrop: "#ffead2",
      surface: "#fff7ee",
      surfaceAlt: "#fff1e2",
      ink: "#4a2f1c",
      inkSoft: "#8a6244",
      inkMute: "#b5895f",
      border: "#f3d9bd",
      accent: "#f2762e",
      accentSoft: "#ffe0c9",
      gold: "#f2a63b",
      silver: "#c9a181",
      bronze: "#c8763e",
    },
    leader: { background: "#ffe9d3", border: "#f2762e" },
    surfaceImage:
      "linear-gradient(180deg, rgba(255,178,122,0.30), rgba(255,247,238,0) 55%)",
    titleFont: SANS,
    bodyFont: SANS,
    swatch: ["#fff7ee", "#f2762e", "#f2a63b"],
  },
  {
    id: "night",
    name: "Night",
    blurb: "Deep navy with neon accents",
    palette: {
      backdrop: "#04081a",
      surface: "#0a1230",
      surfaceAlt: "#0e1739",
      ink: "#e8eeff",
      inkSoft: "#a3b2d8",
      inkMute: "#6b7ba6",
      border: "#1c2a4f",
      accent: "#38e1ff",
      accentSoft: "#0c2740",
      gold: "#ffcf5c",
      silver: "#c6d0e8",
      bronze: "#d68a5c",
    },
    leader: { background: "#0c2740", border: "#38e1ff" },
    surfaceImage:
      "radial-gradient(130% 90% at 50% -20%, rgba(139,92,246,0.22), transparent 60%)",
    titleFont: SANS,
    bodyFont: SANS,
    swatch: ["#0a1230", "#38e1ff", "#8b5cf6"],
  },
];

export const DEFAULT_LEADERBOARD_THEME_ID: LeaderboardThemeId = "clean";

/* Unknown/absent ids fall back to the default so a theme can never leave the
   board unstyled. */
export function getLeaderboardTheme(
  id: LeaderboardThemeId | string | null | undefined,
): LeaderboardTheme {
  return LEADERBOARD_THEMES.find((theme) => theme.id === id) ?? LEADERBOARD_THEMES[0]!;
}

/* Bridge the config into the scoped `.wq-lb` CSS custom properties. */
export function leaderboardThemeVars(theme: LeaderboardTheme): CSSProperties {
  return {
    "--lb-backdrop": theme.palette.backdrop,
    "--lb-surface": theme.palette.surface,
    "--lb-surface-alt": theme.palette.surfaceAlt,
    "--lb-ink": theme.palette.ink,
    "--lb-ink-soft": theme.palette.inkSoft,
    "--lb-ink-mute": theme.palette.inkMute,
    "--lb-border": theme.palette.border,
    "--lb-accent": theme.palette.accent,
    "--lb-accent-soft": theme.palette.accentSoft,
    "--lb-gold": theme.palette.gold,
    "--lb-silver": theme.palette.silver,
    "--lb-bronze": theme.palette.bronze,
    "--lb-leader-bg": theme.leader.background,
    "--lb-leader-border": theme.leader.border,
    "--lb-surface-image": theme.surfaceImage,
    "--lb-title-font": theme.titleFont,
  } as CSSProperties;
}
