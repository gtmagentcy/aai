/**
 * The agent from the AAI launch film, in pixels: a cream drone with one green eye, two rotors and a
 * parcel. Its eye turns amber when something stops it, as it does at the locked gate in the film.
 */
import { fold } from "./art.js";

const BODY = [
  "RRRRR.......RRRRR",
  "..S...CCCCC...S..",
  "..SSSCCCCCCCSSS..",
  "....CCCCCCCCC....",
  "....CCCCCCCCC....",
  "....CCCCCCCCC....",
  ".....CCCCCCC.....",
  "......SSSSS......",
  "......S...S......",
  ".....PPPTPPP.....",
  ".....PPPTPPP.....",
  ".....PPPTPPP.....",
];
const EYE = [".KKK.", "KEGEK", "KEEEK", ".KKK."];
const ROTOR = ["RRRRR", ".RRR.", "..R..", ".RRR."];
export const AGENT_WIDTH = BODY[0].length;
const AGENT_HEIGHT = BODY.length;

/** The key at (x, y) of the drone. `look` -1..1 turns the eye, `spin` picks a rotor frame. */
export function dronePixel(x, y, { look = 0, spin = 0, blocked = false } = {}) {
  if (x < 0 || y < 0 || x >= AGENT_WIDTH || y >= AGENT_HEIGHT) return null;
  if (y === 0) {
    const blade = x < 5 ? x : x - (AGENT_WIDTH - 5);
    return blade >= 0 && ROTOR[spin % ROTOR.length][blade] === "R" ? "rotor" : null;
  }
  const eye = EYE[y - 2]?.[x - 6 - Math.round(look)];
  if (eye === "K") return "socket";
  if (eye === "G") return "glint";
  if (eye === "E") return blocked ? "blocked" : "eye";
  return { C: "body", S: "shade", P: "parcel", T: "tape" }[BODY[y][x]] || null;
}

/** The drone on its own, standing still or hovering. */
export const agent = (pose) => fold(AGENT_WIDTH, AGENT_HEIGHT, (x, y) => dronePixel(x, y, pose));

/**
 * The drone in a strip `width` cells wide, its left edge at `left`, bobbing by one pixel.
 * `speed` (cells per frame, signed) turns the eye and leaves a light trail behind it.
 */
export function flight(width, { left, speed = 0, bob = 0, ...pose }) {
  const x0 = Math.round(left), tail = Math.min(14, Math.round(Math.abs(speed) * 14));
  return fold(width, AGENT_HEIGHT + 2, (x, y) => {
    const key = dronePixel(x - x0, y - bob, { ...pose, look: Math.max(-1, Math.min(1, speed * 4)) });
    if (key || !tail) return key;
    const behind = speed > 0 ? x0 + 3 - x : x - (x0 + AGENT_WIDTH - 4);
    const row = y - bob;
    return behind >= 0 && behind < tail && (row === 5 || (row === 4 && behind < tail / 2)) ? "trail" : null;
  });
}
