import { formatWinRate, type RankedPlayer } from "@/app/wrenque/lib/rankings";
import type { LeaderboardTheme } from "@/app/wrenque/lib/leaderboard-themes";

/* ==========================================================================
   WRENQUE — leaderboard screenshot export.

   The export draws the leaderboard onto an offscreen <canvas> straight from the
   ranking data and the selected theme. It never captures the DOM, so the image
   can't include navigation, menus, modal overlays or unrelated page chrome, and
   the canvas height is derived from the player count so the bottom can never be
   cropped. Dependency-free and entirely client-side.
   ========================================================================== */

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export const EXPORT_WIDTH = 1080;
const BOARD_MARGIN = 40;
const BOARD_PAD_X = 40;
const BOARD_PAD_TOP = 46;
const HEADER_H = 128;
const COL_HEADER_H = 38;
const ROW_H = 66;
const FOOTER_H = 54;
const EMPTY_H = 110;
const BOTTOM_PAD = 22;
const SCALE = 2;

export type LeaderboardExportRow = {
  rank: number;
  name: string;
  wins: number;
  losses: number;
  winRateLabel: string;
};

export type LeaderboardExportOptions = {
  sessionName: string;
  format: string;
  dateLabel: string;
  rows: RankedPlayer[];
  completedCount: number;
  theme: LeaderboardTheme;
};

/* Pure: presentation labels only — the ranking numbers are copied verbatim. */
export function buildExportRows(rows: RankedPlayer[]): LeaderboardExportRow[] {
  return rows.map((row) => ({
    rank: row.rank,
    name: row.name,
    wins: row.wins,
    losses: row.losses,
    winRateLabel: formatWinRate(row.winRate),
  }));
}

/* Height grows by exactly one row per player, so a large leaderboard is never
   clipped and an empty one still renders a complete card. */
export function computeExportHeight(rowCount: number): number {
  const body =
    rowCount > 0
      ? COL_HEADER_H + rowCount * ROW_H + FOOTER_H
      : EMPTY_H;
  const boardH = BOARD_PAD_TOP + HEADER_H + body + BOTTOM_PAD;
  return boardH + BOARD_MARGIN * 2;
}

export function formatSessionDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (maxWidth <= 0 || ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${text.slice(0, mid)}…`;
    if (ctx.measureText(candidate).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, Math.max(lo, 0))}…`;
}

function safeFilename(name: string, themeId: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "wrenque"}-rankings-${themeId}.png`;
}

function downloadCanvas(
  canvas: HTMLCanvasElement,
  filename: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Could not create the screenshot image."));
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      resolve();
    }, "image/png");
  });
}

export async function exportLeaderboardPng(
  options: LeaderboardExportOptions,
): Promise<void> {
  const { sessionName, format, dateLabel, rows, completedCount, theme } =
    options;
  const { palette, leader } = theme;

  const width = EXPORT_WIDTH;
  const height = computeExportHeight(rows.length);
  const canvas = document.createElement("canvas");
  canvas.width = width * SCALE;
  canvas.height = height * SCALE;

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser does not support canvas export.");
  ctx.scale(SCALE, SCALE);

  /* Backdrop + board. */
  ctx.fillStyle = palette.backdrop;
  ctx.fillRect(0, 0, width, height);

  const boardX = BOARD_MARGIN;
  const boardY = BOARD_MARGIN;
  const boardW = width - BOARD_MARGIN * 2;
  const boardH = height - BOARD_MARGIN * 2;

  roundRectPath(ctx, boardX, boardY, boardW, boardH, 28);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const padX = boardX + BOARD_PAD_X;
  const contentRight = boardX + boardW - BOARD_PAD_X;
  const contentW = contentRight - padX;

  /* Column geometry — shared by the header and each row. */
  const statW = 96;
  const rateW = 130;
  const gap = 22;
  const rateRight = contentRight;
  const lossRight = rateRight - rateW - gap;
  const winRight = lossRight - statW - gap;
  const nameX = padX + 60;
  const nameMax = Math.max(40, winRight - statW - gap - nameX);
  const rankCenter = padX + 20;

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  let y = boardY + BOARD_PAD_TOP;

  /* Eyebrow. */
  ctx.fillStyle = palette.inkMute;
  ctx.font = `700 14px ${MONO}`;
  ctx.fillText("SESSION LEADERBOARD", padX, y + 12);
  y += 30;

  /* Title. */
  ctx.fillStyle = palette.ink;
  ctx.font = `700 42px ${theme.titleFont}`;
  ctx.fillText(truncateText(ctx, sessionName, contentW), padX, y + 40);
  y += 54;

  /* Meta. */
  const metaLine = `${dateLabel} · ${format} · ${rows.length} ${
    rows.length === 1 ? "player" : "players"
  } · ${completedCount} ${completedCount === 1 ? "match" : "matches"} played`;
  ctx.fillStyle = palette.inkSoft;
  ctx.font = `500 17px ${theme.bodyFont}`;
  ctx.fillText(truncateText(ctx, metaLine, contentW), padX, y + 18);
  y += 34;

  /* Header divider. */
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(contentRight, y);
  ctx.stroke();
  y += 10;

  if (rows.length === 0) {
    ctx.fillStyle = palette.inkSoft;
    ctx.font = `500 20px ${theme.bodyFont}`;
    ctx.fillText(
      "Finish a game to build the rankings for this session.",
      padX,
      y + 56,
    );
    y += EMPTY_H;
  } else {
    /* Column header. */
    ctx.fillStyle = palette.inkMute;
    ctx.font = `700 13px ${MONO}`;
    ctx.textAlign = "center";
    ctx.fillText("RANK", rankCenter, y + 24);
    ctx.textAlign = "left";
    ctx.fillText("PLAYER", nameX, y + 24);
    ctx.textAlign = "right";
    ctx.fillText("W", winRight, y + 24);
    ctx.fillText("L", lossRight, y + 24);
    ctx.fillText("WIN %", rateRight, y + 24);
    y += COL_HEADER_H;

    /* Rows. */
    rows.forEach((row, index) => {
      const top = y;
      const midY = top + ROW_H / 2 - 1;

      if (index % 2 === 1) {
        ctx.fillStyle = palette.surfaceAlt;
        ctx.fillRect(boardX + 1, top, boardW - 2, ROW_H);
      }
      if (row.rank === 1) {
        ctx.fillStyle = leader.background;
        ctx.fillRect(boardX + 1, top, boardW - 2, ROW_H);
        ctx.fillStyle = leader.border;
        ctx.fillRect(boardX + 1, top, 4, ROW_H);
      }

      /* Rank badge (medal disc for the podium, plain number otherwise). */
      const medal =
        row.rank === 1
          ? palette.gold
          : row.rank === 2
            ? palette.silver
            : row.rank === 3
              ? palette.bronze
              : null;
      ctx.textAlign = "center";
      if (medal) {
        ctx.beginPath();
        ctx.arc(rankCenter, midY + 1, 18, 0, Math.PI * 2);
        ctx.fillStyle = medal;
        ctx.fill();
        ctx.fillStyle = "#2a1e00";
        ctx.font = `700 18px ${MONO}`;
      } else {
        ctx.fillStyle = palette.inkMute;
        ctx.font = `700 18px ${MONO}`;
      }
      ctx.fillText(String(row.rank), rankCenter, midY + 7);

      /* Player name. */
      ctx.textAlign = "left";
      ctx.fillStyle = palette.ink;
      ctx.font = `600 22px ${theme.bodyFont}`;
      ctx.fillText(truncateText(ctx, row.name, nameMax), nameX, midY + 8);

      /* Wins / losses / win rate, right aligned like the on-screen grid. */
      ctx.textAlign = "right";
      ctx.fillStyle = palette.accent;
      ctx.font = `700 20px ${MONO}`;
      ctx.fillText(String(row.wins), winRight, midY + 7);
      ctx.fillStyle = palette.inkSoft;
      ctx.font = `400 20px ${MONO}`;
      ctx.fillText(String(row.losses), lossRight, midY + 7);
      ctx.fillStyle = palette.ink;
      ctx.font = `700 22px ${MONO}`;
      ctx.fillText(
        formatWinRate(row.winRate),
        rateRight,
        midY + 8,
      );

      /* Row separator. */
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, top + ROW_H);
      ctx.lineTo(contentRight, top + ROW_H);
      ctx.stroke();

      y += ROW_H;
    });

    /* Footer brand line. */
    const footerY = boardY + boardH - 26;
    ctx.fillStyle = palette.inkMute;
    ctx.font = `600 13px ${MONO}`;
    ctx.textAlign = "left";
    ctx.fillText("Generated with WrenQue", padX, footerY);
    ctx.textAlign = "right";
    ctx.fillText(theme.name, contentRight, footerY);
  }

  await downloadCanvas(canvas, safeFilename(sessionName, theme.id));
}
