/**
 * The opening scene: over the clouds of the launch film, the agent flies in and leaves the mark and
 * "AAI" behind it, the welcome types itself, and the agent flies off to read the site. Pure functions.
 */
import { AGENT_WIDTH, dronePixel } from "./agent.js";
import { fold, MARK_WIDTH, markPixel } from "./art.js";

export const WELCOME = 4600; // ms
export const SCENE_WIDTH = 61;
const SCENE_HEIGHT = 22, LOGO_TOP = 2, CLOUDS = 15;
const IN = 1500, OUT = 3900, PARK = SCENE_WIDTH - AGENT_WIDTH;

const LETTERS = {
  A: ["..###..", ".#####.", "##...##", "##...##", "##...##", "#######", "#######", "##...##", "##...##", "##...##"],
  I: ["###", "###", "###", "###", "###", "###", "###", "###", "###", "###"],
};
const WORD = [["A", MARK_WIDTH + 3], ["A", MARK_WIDTH + 11], ["I", MARK_WIDTH + 19]];

const smooth = (p) => { const x = Math.max(0, Math.min(1, p)); return x * x * (3 - 2 * x); };

/** Left edge of the agent at `t`: in from the left, a pause beside the word, out to the right. */
export function agentLeft(t) {
  if (t < OUT) return -AGENT_WIDTH + (PARK + AGENT_WIDTH) * smooth(t / IN);
  return PARK + (AGENT_WIDTH + 4) * smooth((t - OUT) / (WELCOME - OUT));
}

function cloud(x, y, t) {
  const at = (drift, a, b, c) => a + b * Math.sin((x + t * drift) / 5.3) + c * Math.sin((x + t * drift) / 2.9 + 1.7);
  const front = SCENE_HEIGHT - at(0.004, 3, 1.4, 0.7), back = SCENE_HEIGHT - at(-0.002, 4.6, 1.5, 0.8);
  if (y >= front) return y < front + 1 ? "cloudLight" : "cloud";
  return y >= back && y >= CLOUDS ? "cloudBack" : null;
}

const STARS = [[5, 0], [19, 1], [31, 0], [44, 1], [57, 0], [12, 13], [38, 13]];

/** The scene at `t` milliseconds, as rows for a Sprite. */
export function scene(t) {
  const left = agentLeft(t), speed = (agentLeft(t + 33) - left);
  const x0 = Math.round(left), bob = Math.floor(t / 380) % 2;
  const pose = { look: Math.min(1, speed), spin: Math.floor(t / 50) };
  return fold(SCENE_WIDTH, SCENE_HEIGHT, (x, y) => {
    const d = dronePixel(x - x0, y - bob, pose);
    if (d) return d;
    if (speed > 0.3 && y - bob === 5 && x < x0 + 4 && x > x0 - 10) return "trail";
    if (x < x0 + 6) { // what the agent has flown past
      const m = markPixel(x, y - LOGO_TOP);
      if (m) return m;
      for (const [ch, at] of WORD) if (LETTERS[ch][y - LOGO_TOP]?.[x - at] === "#") return "ink";
    }
    const c = cloud(x, y, t);
    if (c) return c;
    return STARS.some(([sx, sy], i) => sx === x && sy === y && Math.floor(t / 300 + i * 1.7) % 4) ? "star" : null;
  });
}

const HELLO = "Welcome to AAI";
/** The words at `t`: { hello, cursor, lines: how many of the three tagline parts, site }. */
export function words(t) {
  const typed = Math.max(0, Math.min(HELLO.length, Math.floor((t - 1300) / 45)));
  return { hello: HELLO.slice(0, typed), cursor: t > 1200 && typed < HELLO.length, lines: Math.max(0, Math.min(3, Math.floor((t - 1700) / 350))), site: t > 3000 };
}
