/**
 * The guided demo at the top of the welcome page: seven steps of AAI Lens
 * checking gtmagentcy.com/aai/, played over real captures of the panel
 * (scripts/demo-capture.mjs writes demo/*.webp and demo/demo.json). Every
 * number in a caption comes from demo.json, i.e. from that scan.
 *
 * The stage is decorative (aria-hidden); the caption carries the step and is
 * announced. Autoplays once when it scrolls into view, stops on the last step
 * with Replay. With prefers-reduced-motion it shows each step's end state,
 * without movement, and doesn't autoplay.
 */
import { track } from "../lib/usage.js";

const $ = (id) => document.getElementById(id);
const stage = $("stage");
// Anonymous usage counts (src/lib/usage.js): the demo started and reached its end, once per page view.
const counted = new Set();
const once = (ev) => { if (!counted.has(ev)) { counted.add(ev); track(ev); } };
if (stage) init();

async function init() {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const mac = /mac/i.test(navigator.userAgentData?.platform || navigator.platform || "");
  const key = mac ? "⌥⇧L" : "Alt+Shift+L";
  let d = null;
  try { d = await (await fetch("demo/demo.json")).json(); } catch { /* captions fall back to text without numbers */ }

  const STEPS_N = 10;
  const s = d?.scan;
  const host = d?.host || "gtmagentcy.com";
  const where = d ? `${host}${d.path}` : "gtmagentcy.com/aai/";
  if (d) {
    $("demo-url").textContent = where;
    $("demo-prompt-host").textContent = host;
    if (d.title) $("demo-tab-title").textContent = d.title;
    $("demo-sub").textContent = `Pin it, open it, scan ${where}: ${STEPS_N} steps, captured from a real scan with AAI Lens ${s.version} on ${d.captured}.`;
    $("demo-fix").replaceChildren(...d.fixHead.map((l) => Object.assign(document.createElement("span"), { textContent: l })));
  }
  const biggest = s && /Biggest win: (.+?)\.?$/.exec(s.verdict)?.[1];

  const STEPS = [
    { title: "Pin: open the Extensions menu", text: `First, pin AAI Lens. On ${where} its icon isn't in the toolbar yet: click the Extensions button, the puzzle piece.`, ms: 4200, run: pin1 },
    { title: "Pin: click the pin", text: "Chrome's Extensions menu opens. Click the pin next to AAI Lens.", ms: 4200, run: pin2 },
    { title: "Pin: it's in your toolbar", text: "Now it stays in your toolbar.", ms: 3600, run: pin3 },
    { title: "Open AAI Lens", text: `Click the AAI Lens icon (or press ${key}). The panel opens on “${s?.waitingTitle || "Waiting for your OK"}”.`, ms: 5200, run: step1 },
    { title: "Allow this one site", text: `Chrome asks for access to this one site, ${host}. Click Allow. Lens asks only for the site you are on, once.`, ms: 5000, run: step2 },
    { title: "The scan runs", text: s ? `The scan runs and the rings fill: SEO ${s.seo}/100 for this page, AAI ${s.aai}/${s.of} ${s.band} for the site.` : "The scan runs and the rings fill: the SEO score and the AAI score.", ms: 5600, run: step3 },
    { title: "The verdict", text: biggest ? `The Overview verdict names the biggest fix in one line: ${biggest}.` : "The Overview verdict names the biggest fix in one line.", ms: 5200, run: step4 },
    { title: "AAI tab", text: "The AAI tab: the five dimensions, each with its checks and fixes. Value before the gate is shown as “needs a walk-through”.", ms: 5600, run: step5 },
    { title: "Agent run", text: s ? `Agent run: a replay of an agent trying the site, built from the scan with no AI model, ending on its verdict: “${s.runResult}”.` : "Agent run: a replay of an agent trying the site, built from the scan with no AI model, ending on its verdict.", ms: 6400, run: step6 },
    { title: "Copy fix list", text: "Copy fix list: “Fix list copied.” Paste it into your coding agent and it works through the fixes.", ms: 6400, run: step7 },
  ];

  /* ------------------------------------------------------------ stage helpers */
  const win = stage.querySelector(".win");
  const side = $("demo-side");
  const frames = [...side.querySelectorAll(".frame")];
  const cursor = $("demo-cursor");
  const hl = $("demo-hl");
  let token = 0;
  let fastToken = -1; // a step re-drawn at its end state (after a resize)
  const instant = reduced;

  class Stop extends Error {}
  const wait = (ms, t) => new Promise((res, rej) => {
    if (t !== token) return rej(new Stop());
    if (instant || t === fastToken) return res();
    setTimeout(() => (t === token ? res() : rej(new Stop())), ms);
  });
  const frame = (name) => frames.forEach((f) => f.classList.toggle("on", f.dataset.f === name));
  const box = (el) => {
    const w = win.getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left - w.left, y: r.top - w.top, w: r.width, h: r.height };
  };
  /** A region of the panel capture (fractions from demo.json), in stage pixels. */
  const region = (name) => {
    const g = d?.regions?.[name];
    if (!g) return null;
    const b = box(side);
    // The capture fills the side's width (object-fit: cover, top).
    const scale = b.w / d.panel.width;
    return { x: b.x + g.x * b.w, y: b.y + g.y * d.panel.height * scale, w: g.w * b.w, h: g.h * d.panel.height * scale };
  };
  const point = (r, fx = 0.5, fy = 0.5) => r && { x: r.x + r.w * fx, y: r.y + r.h * fy };
  const move = (p) => { if (p) cursor.style.transform = `translate(${p.x}px, ${p.y}px)`; };
  const click = async (t) => {
    cursor.classList.remove("click");
    void cursor.offsetWidth;
    cursor.classList.add("click");
    await wait(260, t);
  };
  const highlight = (r, pad = 4) => {
    if (!r) return hl.classList.remove("on");
    Object.assign(hl.style, { left: `${r.x - pad}px`, top: `${r.y - pad}px`, width: `${r.w + pad * 2}px`, height: `${r.h + pad * 2}px` });
    hl.classList.add("on");
  };
  const show = (id, on) => $(id).classList.toggle("on", on);
  const rest = () => { const b = box(stage.querySelector(".page")); return { x: b.x + b.w * 0.4, y: b.y + b.h * 0.55 }; };

  /** Every step starts from a known state, so a jump lands correctly. */
  function base({ open = true, f = "p1-waiting", pinned = true, menu = false, pin = pinned } = {}) {
    stage.classList.toggle("pinned", pinned);
    stage.classList.remove("pop");
    show("demo-menu", menu);
    $("demo-puzzle").classList.toggle("on", menu);
    $("demo-pin").classList.toggle("on", pin);
    side.classList.toggle("open", open);
    frame(f);
    show("demo-prompt", false);
    show("demo-agent", false);
    highlight(null);
  }

  /* ------------------------------------------------------------ the steps */
  async function pin1(t) {
    base({ open: false, pinned: false });
    move(rest());
    await wait(700, t);
    move(point(box($("demo-puzzle"))));
    await wait(900, t);
    await click(t);
    show("demo-menu", true);
    $("demo-puzzle").classList.add("on");
  }
  async function pin2(t) {
    base({ open: false, pinned: false, menu: true });
    move(point(box($("demo-puzzle"))));
    await wait(500, t);
    const pin = box($("demo-pin"));
    move(point(pin));
    highlight(box(stage.querySelector(".xmenu-row")), 2);
    await wait(1000, t);
    await click(t);
    $("demo-pin").classList.add("on");
    await wait(250, t);
    move(point(pin, 1.4, 1.6));
  }
  async function pin3(t) {
    base({ open: false, pinned: false, menu: true, pin: true });
    move(point(box($("demo-pin"))));
    await wait(600, t);
    show("demo-menu", false);
    $("demo-puzzle").classList.remove("on");
    stage.classList.add("pinned", "pop");
    await wait(350, t);
    highlight(box($("demo-icon")), 5);
    move(rest());
  }
  async function step1(t) {
    base({ open: false });
    move(rest());
    await wait(500, t);
    move(point(box($("demo-icon"))));
    await wait(900, t);
    await click(t);
    highlight(box($("demo-icon")), 4);
    side.classList.add("open");
    await wait(900, t);
    highlight(null);
  }
  async function step2(t) {
    base({ f: "p1-waiting" });
    move(point(box($("demo-icon"))));
    show("demo-prompt", true);
    await wait(700, t);
    const allow = box($("demo-allow"));
    move(point(allow));
    highlight(allow, 4);
    await wait(1000, t);
    await click(t);
    show("demo-prompt", false);
    highlight(null);
    frame("p2-scanning");
  }
  async function step3(t) {
    base({ f: "p2-scanning" });
    move(point(region("rings"), 0.97, 0.9));
    await wait(1400, t);
    frame("p3-rings");
    highlight(region("rings"), 6);
    await wait(700, t);
    frame("p3-overview");
  }
  async function step4(t) {
    base({ f: "p3-overview" });
    move(point(region("verdict"), 0.92, 0.9));
    await wait(400, t);
    highlight(region("verdict"), 8);
  }
  async function step5(t) {
    base({ f: "p3-overview" });
    move(point(region("tabAai")));
    await wait(900, t);
    await click(t);
    frame("p5-aai");
    await wait(600, t);
    highlight(region("value"), 3);
    move(point(region("value"), 0.75, 0.7));
  }
  async function step6(t) {
    base({ f: "p5-aai" });
    move(point(region("tabRun")));
    await wait(900, t);
    await click(t);
    frame("p6-run");
    move(point(region("tabRun"), 0.5, 2.5));
    await wait(2200, t);
    frame("p6-run-end");
    await wait(400, t);
    highlight(region("result"), 4);
  }
  async function step7(t) {
    base({ f: "p3-overview" });
    move(point(region("copy")));
    await wait(900, t);
    await click(t);
    frame("p7-copied");
    highlight(region("toast"), 3);
    await wait(1300, t);
    highlight(null);
    show("demo-agent", true);
    move(point(box($("demo-agent")), 0.85, 0.07));
  }

  /* ------------------------------------------------------------ the player */
  const dotsEl = $("demo-dots");
  const dots = STEPS.map((st, i) => {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "dot" });
    b.setAttribute("aria-label", `Step ${i + 1}: ${st.title}`);
    b.addEventListener("click", () => go(i, false));
    dotsEl.append(b);
    return b;
  });
  const playBtn = $("demo-play"), playLabel = $("demo-play-label"), bar = $("demo-progress");
  let i = 0, playing = false, timer = null, started = 0, left = 0;

  function setMode(mode) {
    playBtn.dataset.mode = mode;
    const label = { play: "Play", pause: "Pause", replay: "Replay" }[mode];
    playLabel.textContent = label;
    playBtn.setAttribute("aria-label", mode === "replay" ? "Replay the demo" : `${label} the demo`);
  }
  function render() {
    $("demo-count").textContent = `Step ${i + 1} of ${STEPS.length}`;
    $("demo-text").textContent = STEPS[i].text;
    dots.forEach((b, k) => (k === i ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current")));
    $("demo-prev").disabled = i === 0;
    $("demo-next").disabled = i === STEPS.length - 1;
  }
  function runStep(fast = false) {
    const t = ++token;
    if (fast) fastToken = t;
    STEPS[i].run(t).catch((e) => { if (!(e instanceof Stop)) console.error(e); });
  }
  function progress(full) {
    bar.style.transition = "none";
    bar.style.width = full ? "100%" : "0%";
  }
  function schedule(ms) {
    clearTimeout(timer);
    started = performance.now();
    left = ms;
    if (!instant) {
      void bar.offsetWidth;
      bar.style.transition = `width ${ms}ms linear`;
      bar.style.width = "100%";
    }
    timer = setTimeout(advance, ms);
  }
  function advance() {
    if (i < STEPS.length - 1) {
      i++;
      render();
      progress(false);
      runStep();
      schedule(STEPS[i].ms);
    } else {
      playing = false;
      setMode("replay");
      once("welcome_demo_complete");
    }
  }
  /** Jump to a step. From the controls, playback pauses there. */
  function go(n, keepPlaying) {
    i = Math.max(0, Math.min(STEPS.length - 1, n));
    clearTimeout(timer);
    timer = null;
    left = 0;
    if (!keepPlaying) { playing = false; setMode(i === STEPS.length - 1 ? "replay" : "play"); }
    render();
    progress(false);
    runStep();
    if (playing) schedule(STEPS[i].ms);
  }
  function play() {
    once("welcome_demo_play");
    if (playBtn.dataset.mode === "replay") { playing = true; setMode("pause"); return go(0, true); }
    playing = true;
    setMode("pause");
    if (left && timer === null) return schedule(left);
    runStep();
    schedule(STEPS[i].ms);
  }
  function pause() {
    playing = false;
    clearTimeout(timer);
    timer = null;
    left = Math.max(300, left - (performance.now() - started));
    const w = getComputedStyle(bar).width;
    bar.style.transition = "none";
    bar.style.width = w;
    setMode("play");
  }
  playBtn.addEventListener("click", () => (playing ? pause() : play()));
  $("demo-prev").addEventListener("click", () => go(i - 1, false));
  $("demo-next").addEventListener("click", () => go(i + 1, false));
  $("demo").addEventListener("keydown", (e) => {
    if (e.target.closest("a")) return;
    if (e.key === "ArrowRight") { e.preventDefault(); go(i + 1, false); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1, false); }
  });

  // Reduced motion: each step's end state, no movement, no autoplay.
  if (instant) stage.classList.add("static");
  setMode("play");
  render();
  runStep();
  // A resize moves the targets: redraw this step at its end state (playback timing is unchanged).
  let resizing = null;
  addEventListener("resize", () => { clearTimeout(resizing); resizing = setTimeout(() => runStep(true), 150); });

  // Autoplay once, the first time the demo is at least half on screen.
  if (!reduced && "IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        if (!playing && i === 0) play();
      }
    }, { threshold: 0.5 });
    io.observe(stage);
  }
  window.__demo = { steps: STEPS.length, go: (n) => go(n, false), state: () => ({ i, playing, mode: playBtn.dataset.mode }), data: d };
}
