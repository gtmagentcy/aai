import React, { useEffect, useState } from "react";
import { Box, Static, Text, useApp, useStdout } from "ink";
import { agent, AGENT_WIDTH, flight } from "./agent.js";
import { bar, bigNumber, mark, MARK_WIDTH } from "./art.js";
import { agentColors } from "./theme.js";
import { scene, WELCOME, words } from "./welcome.js";
import { blockedNow, ease, groups, reveal, startWith, STATIONS } from "./timeline.js";

const DRAW = 650;       // the mark wipes in
const MIN_SCAN = 2400;  // a fast site still gets a readable scan
const FRAME = 33;
const SPIN = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
const RAIL_GAP = 11;
const RAIL = (STATIONS.length - 1) * RAIL_GAP + 1;
const WING = (AGENT_WIDTH - 1) / 2; // the agent hovers centred over a station
const SHORT = { "Value before the gate": "Value" };

function Mark({ colors, drawn = 1, beat = null }) {
  // While scanning, a pulse passes from the ink chevron to the accent one.
  const dim = (key) => beat != null && (key === "ink" ? beat >= 0.5 : beat < 0.5);
  return (
    <Box flexDirection="column" width={MARK_WIDTH} flexShrink={0}>
      {mark(drawn).map((runs, i) => (
        <Text key={i}>
          {runs.map((r, j) => <Text key={j} color={r.key === "accent" ? colors.accent : undefined} dimColor={!!r.key && dim(r.key)}>{r.text}</Text>)}
        </Text>
      ))}
    </Box>
  );
}

function Header({ colors, host, status, drawn, beat }) {
  return (
    <Box marginTop={1} marginLeft={2} gap={3}>
      <Mark colors={colors} drawn={drawn} beat={beat} />
      <Box flexDirection="column" justifyContent="center" flexGrow={1}>
        <Text><Text bold>AAI</Text><Text dimColor>  Agent Application Interface</Text></Text>
        <Text color={colors.accentText} wrap="truncate-end">{host}</Text>
        <Text dimColor wrap="truncate-end">{status}</Text>
      </Box>
    </Box>
  );
}

/** Rows from art.js in the agent's colours. Without colour the eye is left as a hole in the body. */
function Sprite({ colors, rows }) {
  const c = agentColors(colors);
  if (process.env.NO_COLOR) return rows.map((runs, i) => <Text key={i}>{runs.map((r) => (r.key === "socket" || r.key === "eye" || r.key === "blocked" ? " ".repeat(r.text.length) : r.under && r.under !== "socket" ? "█".repeat(r.text.length) : r.text)).join("")}</Text>);
  return rows.map((runs, i) => (
    <Text key={i}>{runs.map((r, j) => <Text key={j} color={c[r.key]} backgroundColor={r.under ? c[r.under] : undefined}>{r.text}</Text>)}</Text>
  ));
}

const TAGLINE = ["UI for people.", "API for developers.", "AAI for agents."];
function Welcome({ colors, host, t }) {
  const w = words(t);
  return (
    <Box flexDirection="column" marginTop={1} marginLeft={2}>
      <Sprite colors={colors} rows={scene(t)} />
      <Box flexDirection="column" marginTop={1} height={4}>
        <Text><Text bold>{w.hello}</Text>{w.cursor ? <Text color={colors.accent}>▌</Text> : " "}</Text>
        <Text>{TAGLINE.slice(0, w.lines).map((s, i) => <Text key={i} color={i === 2 ? colors.accentText : undefined} dimColor={i < 2}>{s} </Text>)} </Text>
        <Text> </Text>
        <Text wrap="truncate-end">{w.site ? <Text><Text dimColor>Let's see </Text>{host}<Text dimColor> the way an agent sees it.</Text></Text> : " "}</Text>
      </Box>
    </Box>
  );
}

/** Five stations, and the agent flying to the one it is reading. */
function Route({ colors, seen, position, speed, blocked, now }) {
  const cells = Array.from({ length: RAIL }, (_, x) => {
    if (x % RAIL_GAP) return <Text key={x} dimColor>─</Text>;
    return seen.has(STATIONS[x / RAIL_GAP]) ? <Text key={x} color={colors.accent}>●</Text> : <Text key={x} dimColor>○</Text>;
  });
  return (
    <Box flexDirection="column" marginLeft={2} marginTop={1}>
      <Sprite colors={colors} rows={flight(RAIL + 2 * WING, { left: position * RAIL_GAP, speed, blocked, spin: Math.floor(now / 50), bob: Math.floor(now / 380) % 2 })} />
      <Box marginLeft={WING} flexDirection="column">
        <Text>{cells}</Text>
        <Text dimColor>{STATIONS.map((s) => (SHORT[s] || s).padEnd(RAIL_GAP)).join("").trimEnd()}</Text>
      </Box>
    </Box>
  );
}

function Requests({ colors, requests, now }) {
  const last = requests.slice(-4);
  return (
    <Box flexDirection="column" marginLeft={2} marginTop={1} height={4}>
      {last.map((r) => {
        const ok = r.status >= 200 && r.status < 400;
        return (
          <Text key={requests.indexOf(r)} wrap="truncate-end">
            {r.status == null ? <Text color={colors.accent}>{SPIN[Math.floor(now / 80) % SPIN.length]}  </Text>
              : <Text color={ok ? colors.accentText : undefined} dimColor={!ok}>{r.status || "ERR"}</Text>}
            <Text dimColor>{r.method.padStart(6)} </Text>{r.path}
            {r.ms != null && <Text dimColor>  {r.ms} ms</Text>}
          </Text>
        );
      })}
    </Box>
  );
}

function Check({ colors, check, untested }) {
  const icon = check.pass ? "✓" : untested ? "·" : "✗";
  const label = untested ? (check.pass ? "Signs found" : "No signs yet") : check.label;
  return (
    <Box marginLeft={4}>
      <Box width={2} flexShrink={0}><Text color={check.pass ? colors.accentText : untested ? undefined : colors.warn}>{icon}</Text></Box>
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>
        <Text>{label}<Text dimColor>  {check.detail}</Text></Text>
        {check.fix && <Text><Text color={untested ? undefined : colors.warn} dimColor={untested}>{untested ? "next" : "fix"}</Text>  {check.fix}</Text>}
      </Box>
    </Box>
  );
}

function Dimension({ colors, group, shown = Infinity, share = 1 }) {
  const b = bar(group.of ? (group.got / group.of) * share : 0, 20);
  return (
    <Box flexDirection="column" marginTop={1}>
      <Box marginLeft={2}>
        <Box width={24} flexShrink={0}><Text bold>{group.dim}</Text></Box>
        {group.untested ? <Text dimColor>needs a walk-through, not in the 75</Text>
          : <Text><Text color={colors.accent}>{b.fill}</Text><Text dimColor>{b.rest}  {fmt(share < 1 ? Math.floor(group.got * share) : group.got)}/{group.of}</Text></Text>}
      </Box>
      {group.checks.slice(0, shown).map((c) => <Check key={c.id} colors={colors} check={c} untested={group.untested} />)}
    </Box>
  );
}

function Score({ colors, result, gs, share, now, width }) {
  const e = result.estimate;
  const b = bar((e.total / e.of) * share, 40);
  const next = startWith(gs);
  const settled = share >= 1;
  return (
    <Box flexDirection="column" marginTop={1} marginLeft={2}>
     <Box gap={3}>
      {width >= 76 && <Box flexDirection="column" width={AGENT_WIDTH} flexShrink={0}><Sprite colors={colors} rows={agent({ blocked: e.capped, spin: settled ? 0 : Math.floor(now / 50), look: settled ? 0 : 1 })} /></Box>}
      <Box flexDirection="column">
      <Box gap={3}>
        <Box flexDirection="column" alignItems="flex-end" width={String(e.total).length * 4 - 1} flexShrink={0}>{bigNumber(Math.round(e.total * share)).map((row, i) => <Text key={i} color={colors.accent}>{row}</Text>)}</Box>
        <Box flexDirection="column">
          <Text><Text dimColor>out of {e.of}, public estimate</Text>{settled && <Text bold>  {e.band}</Text>}</Text>
          <Text><Text color={colors.accent}>{b.fill}</Text><Text dimColor>{b.rest}</Text></Text>
          <Text dimColor>{result.passed}/{result.total} checks pass</Text>
        </Box>
      </Box>
      <Box flexDirection="column" marginTop={1}>
        {e.capped ? <Text color={colors.warn}>Capped at 10: robots.txt blocks AI agents. Fix that first.</Text>
          : next ? <Text>Start with <Text bold>{next.dim}</Text>: {fmt(next.points)} points open.</Text>
            : <Text>Every scored check passes.</Text>}
      </Box>
      </Box>
     </Box>
      <Box marginTop={1}>
        <Text dimColor>A lint of the public site, not the AAI score. Value before the gate needs a walk-through.</Text>
      </Box>
    </Box>
  );
}
const fmt = (n) => String(Math.round(n * 10) / 10);

/**
 * `scan` is a plain object the runner fills in: { host, opened, start, requests, result, failed }.
 * `start` is null during the welcome; `begin` is called once when it ends.
 */
export function Scan({ scan, colors, begin, clock = Date.now }) {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const [now, setNow] = useState(clock());
  const [rail] = useState({ position: -2.2, speed: 0 });
  const [timing] = useState({ revealAt: null });
  useEffect(() => { const t = setInterval(() => setNow(clock()), FRAME); return () => clearInterval(t); }, []);

  const welcoming = scan.start == null;
  const welcomed = welcoming && now - scan.opened >= WELCOME;
  useEffect(() => { if (welcomed) begin(); }, [welcomed]);

  const age = welcoming ? 0 : now - scan.start;
  if (scan.result && timing.revealAt == null && age >= MIN_SCAN) timing.revealAt = now;
  const gs = scan.result ? groups(scan.result) : [];
  const r = timing.revealAt == null ? null : reveal(gs, now - timing.revealAt);
  const over = scan.failed || r?.over;
  useEffect(() => { if (over) exit(); }, [over]);

  const width = Math.min(stdout.columns || 80, 100) - 1;
  // Finished parts go to the scrollback once and are never redrawn, so a long report can't flicker.
  const finished = r ? [{ id: "header" }, ...gs.slice(0, r.done).map((g) => ({ id: g.dim, group: g }))] : [];
  const current = scan.requests.at(-1);
  if (!r && !welcoming) {
    const target = Math.max(0, STATIONS.indexOf(current?.station));
    const step = Math.max(-0.16, Math.min(0.16, (target - rail.position) * 0.14));
    rail.speed = Math.abs(step) < 0.01 ? 0 : step * RAIL_GAP;
    rail.position += step;
  }

  return (
    <>
      <Static items={finished}>
        {(item) => (
          <Box key={item.id} width={width}>
            {item.group ? <Dimension colors={colors} group={item.group} />
              : <Header colors={colors} host={scan.result.url} status={`Read ${scan.requests.length} public pages and files as an agent would`} />}
          </Box>
        )}
      </Static>
      {welcoming && <Welcome colors={colors} host={scan.host} t={Math.min(now - scan.opened, WELCOME)} />}
      {!welcoming && !r && !scan.failed && (
        <Box flexDirection="column" width={width}>
          <Header colors={colors} host={scan.host} status="Reading the site as an agent would" drawn={ease(age / DRAW)} beat={age < DRAW ? null : ((age - DRAW) % 900) / 900} />
          <Route colors={colors} seen={new Set(scan.requests.filter((q) => q.status != null).map((q) => q.station))} position={rail.position} speed={rail.speed} blocked={blockedNow(scan.requests)} now={now} />
          <Requests colors={colors} requests={scan.requests} now={now} />
        </Box>
      )}
      {r?.current && <Box width={width}><Dimension colors={colors} group={gs[r.current.index]} shown={r.current.shown} share={r.current.share} /></Box>}
      {r && !r.current && <Box width={width}><Score colors={colors} result={scan.result} gs={gs} share={r.score} now={now} width={width} /></Box>}
    </>
  );
}
