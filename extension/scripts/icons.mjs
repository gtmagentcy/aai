/**
 * Rasterise the icons with headless Chrome (the renderer that will show them).
 * icons/icon16.svg is a separate, heavier drawing for 16px; icon.svg is everything else.
 * Also writes store/store-icon-128.png: 96px artwork inside 16px of transparent padding.
 */
import { mkdtemp, writeFile, readFile, rm, copyFile, mkdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const big = await readFile(join(root, "icons/icon.svg"), "utf8");
const small = await readFile(join(root, "icons/icon16.svg"), "utf8");
const work = await mkdtemp(join(tmpdir(), "aai-lens-icons-"));
await mkdir(join(root, "store"), { recursive: true });

async function render(svg, size, out, pad = 0) {
  const inner = size - pad * 2;
  const html = `<!doctype html><meta charset=utf-8><style>html,body{margin:0;width:${size}px;height:${size}px;overflow:hidden;background:transparent}
    svg{display:block;width:${inner}px;height:${inner}px;margin:${pad}px}</style>${svg}`;
  const page = join(work, `p${size}-${pad}.html`);
  await writeFile(page, html);
  const shot = join(work, `o${size}-${pad}.png`);
  await run(CHROME, ["--headless", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
    "--default-background-color=00000000", `--window-size=${size},${size}`, `--screenshot=${shot}`, `file://${page}`]);
  await copyFile(shot, out);
  process.stdout.write(out.replace(root + "/", "") + " ");
}
await render(small, 16, join(root, "icons/icon16.png"));
for (const s of [32, 48, 128, 256]) await render(big, s, join(root, `icons/icon${s}.png`));
await render(big, 128, join(root, "store/store-icon-128.png"), 16);
await rm(work, { recursive: true, force: true });
console.log("\ndone");
