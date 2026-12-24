/**
 * Pixel art as text. A terminal cell holds two square pixels (▀ ▄ █), so the mark and the score
 * digits are drawn on a pixel grid and folded into rows. Pure functions: no Ink, no clock.
 */

/** Folds pixel(x, y) -> key | null into rows of runs: [[{ key, under, text }]]. `under` colours the lower half. */
export function fold(width, height, pixel) {
  const rows = [];
  for (let y = 0; y < height; y += 2) {
    const runs = [];
    for (let x = 0; x < width; x++) {
      const a = pixel(x, y), b = y + 1 < height ? pixel(x, y + 1) : null;
      const key = a || b || null, under = a && b && a !== b ? b : null;
      const ch = under ? "▀" : a && b ? "█" : a ? "▀" : b ? "▄" : " ";
      const last = runs.at(-1);
      if (last && last.key === key && last.under === under) last.text += ch; else runs.push({ key, under, text: ch });
    }
    rows.push(runs);
  }
  return rows;
}

const H = 10, STROKE = 4, STEP = 8;
export const MARK_WIDTH = STEP + H / 2 - 1 + STROKE;

/** The double chevron: "ink" then "accent". `drawn` 0..1 wipes it in from the left. */
export function mark(drawn = 1) {
  const edge = drawn * (MARK_WIDTH + 1);
  return fold(MARK_WIDTH, H, (x, y) => {
    return x < edge ? markPixel(x, y) : null;
  });
}

export function markPixel(x, y) {
  if (y < 0 || y >= H) return null;
  const lean = Math.min(y, H - 1 - y);
  if (x >= lean && x < lean + STROKE) return "ink";
  if (x >= STEP + lean && x < STEP + lean + STROKE) return "accent";
  return null;
}

const DIGITS = {
  0: "111101101101101111", 1: "010110010010010111", 2: "111001001111100111", 3: "111001011001001111", 4: "101101101111001001",
  5: "111100111001001111", 6: "111100111101101111", 7: "111001001010010010", 8: "111101111101101111", 9: "111101101111001111",
};

/** A number in 3x6 pixel digits: three rows of text. */
export function bigNumber(n) {
  const s = String(n);
  const rows = fold(s.length * 4 - 1, 6, (x, y) => (x % 4 < 3 && DIGITS[s[Math.floor(x / 4)]][y * 3 + (x % 4)] === "1" ? "on" : null));
  return rows.map((r) => r.map((run) => run.text).join(""));
}

const EIGHTHS = ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"];
/** A bar of `width` cells, smooth to an eighth of a cell: { fill, rest }. */
export function bar(share, width) {
  const eighths = Math.round(Math.max(0, Math.min(1, share)) * width * 8);
  const fill = "█".repeat(eighths >> 3) + EIGHTHS[eighths & 7];
  return { fill, rest: "·".repeat(width - Math.ceil(eighths / 8)) };
}
