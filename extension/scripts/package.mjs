/**
 * Builds the Web Store upload: dist/aai-lens-<version>.zip with the extension files only
 * (manifest.json, the PNG icons, src/). No tests, docs, store art, scripts or SVG sources.
 *
 *   node scripts/package.mjs        then: ROOT=<unzipped dir> node scripts/load-check.mjs
 */
import { readFile, mkdir, rm, mkdtemp, cp } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const brand = await readFile(join(root, "src/brand.js"), "utf8");
const v = manifest.version;
if (pkg.version !== v || !brand.includes(`version: "${v}"`)) throw new Error(`version mismatch: manifest ${v}, package.json ${pkg.version}, src/brand.js`);

const stage = await mkdtemp(join(tmpdir(), "aai-lens-pkg-"));
await cp(join(root, "manifest.json"), join(stage, "manifest.json"));
await mkdir(join(stage, "icons"));
for (const s of [16, 32, 48, 128]) await cp(join(root, `icons/icon${s}.png`), join(stage, `icons/icon${s}.png`));
await cp(join(root, "src"), join(stage, "src"), { recursive: true, filter: (p) => !/\.DS_Store$/.test(p) });

await mkdir(join(root, "dist"), { recursive: true });
const out = join(root, "dist", `aai-lens-${v}.zip`);
await rm(out, { force: true });
await run("zip", ["-r", "-X", "-q", out, "."], { cwd: stage });
const { stdout } = await run("unzip", ["-l", out]);
await rm(stage, { recursive: true, force: true });
console.log(stdout.trim().split("\n").slice(-1)[0].trim(), "→", out);
