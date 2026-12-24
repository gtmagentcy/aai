/**
 * The AAI palette in a terminal. Same tokens as app/app.css: one accent, amber for a failing check,
 * never red. A terminal rarely says what its background is; when it doesn't, the brand accent and
 * amber are used as they are, because both stay above 4:1 on white and on black.
 */
const LIGHT = { accent: "#098969", accentText: "#076b52", warn: "#b45309" };
const DARK = { accent: "#2bb38d", accentText: "#5fd0ad", warn: "#f0a35a" };
const EITHER = { accent: "#098969", accentText: "#098969", warn: "#b45309" };

/** The agent keeps the film's colours on any background; only its eye is the accent. */
export const agentColors = (colors) => ({
  body: "#eadfc8", shade: "#a89c86", rotor: "#8d9896", socket: "#1d2422", glint: "#d5fff0",
  eye: "#2bb38d", blocked: "#f0a35a", trail: colors.accent, parcel: "#b97f45", tape: "#e2b877",
  accent: colors.accent, star: "#8d9896", cloudLight: "#f6dcc3", cloud: "#e8bfa6", cloudBack: "#a99bc0",
});

export function theme(env = process.env) {
  if (env.AAI_THEME === "dark") return DARK;
  if (env.AAI_THEME === "light") return LIGHT;
  // COLORFGBG is "fg;bg" (or "fg;default;bg"): 7 and 9 to 15 are light backgrounds.
  const bg = /;(\d+)$/.exec(env.COLORFGBG || "")?.[1];
  if (bg == null) return EITHER;
  return +bg === 7 || +bg >= 9 ? LIGHT : DARK;
}
