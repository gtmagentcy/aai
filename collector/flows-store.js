/** Saved flows: one JSON file next to the events (~/.aai/flows.json). Local, like everything else. */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cleanFlow, fromTemplate, flowStatus, TEMPLATES } from "../lib/flows.js";

export async function openFlows(dir) {
  const file = path.join(dir, "flows.json");
  let flows = [];
  try { flows = (JSON.parse(await readFile(file, "utf8")).flows || []).map(cleanFlow); } catch {}
  let queue = Promise.resolve();
  const write = () => (queue = queue.then(() => writeFile(file, JSON.stringify({ flows }, null, 2))).catch(() => {}));
  const find = (key) => flows.find((f) => f.id === key) || flows.find((f) => f.name.toLowerCase() === String(key || "").toLowerCase());

  return {
    file,
    list: () => flows,
    get: find,
    templates: () => Object.entries(TEMPLATES).map(([key, t]) => ({ key, name: t.name, job: t.job, boxes: t.nodes.length })),
    async create(template, site) { const f = fromTemplate(template, site); flows.push(f); await write(); return f; },
    async save(raw) {
      const f = cleanFlow(raw);
      const i = flows.findIndex((x) => x.id === f.id);
      if (i === -1) flows.push(f); else flows[i] = f;
      await write();
      return f;
    },
    async remove(id) { const n = flows.length; flows = flows.filter((f) => f.id !== id); await write(); return flows.length < n; },
    status(key, events, days = 30, evidence = 20) { const f = find(key); return f ? flowStatus(f, events, { days, evidence }) : null; },
  };
}
