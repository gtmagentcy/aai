/** Bundles cli/ui (Ink and React included) into cli/dist/ui.mjs, with the licences of what it bundles. */
import { build } from "esbuild";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const { metafile } = await build({
  absWorkingDir: root,
  entryPoints: ["cli/ui/index.jsx"],
  outfile: "cli/dist/ui.mjs",
  bundle: true, minify: true, metafile: true, platform: "node", format: "esm", target: "node22",
  // Ink's devtools bridge is for developing Ink apps and imports a package we don't ship.
  plugins: [{ name: "no-devtools", setup(b) { b.onLoad({ filter: /ink[\\/]build[\\/]devtools\.js$/ }, () => ({ contents: "" })); } }],
  define: { "process.env.NODE_ENV": '"production"' },
  // Some of Ink's dependencies are CommonJS and require() Node built-ins.
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
});

const dirs = new Set(Object.keys(metafile.inputs).map((f) => /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(f)?.[1]).filter(Boolean));
const notices = [...dirs].sort().map((dir) => {
  const p = JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8"));
  const file = readdirSync(join(root, dir)).find((f) => /^licen[cs]e/i.test(f));
  return `${p.name} ${p.version} (${p.license})\n\n${file && existsSync(join(root, dir, file)) ? readFileSync(join(root, dir, file), "utf8").trim() : "No licence file in the package."}\n`;
});
writeFileSync(join(root, "cli/dist/THIRD-PARTY-LICENSES.txt"), `cli/dist/ui.mjs bundles these packages.\n\n${notices.join("\n---\n\n")}`);
const kb = Math.round(Object.values(metafile.outputs)[0].bytes / 1024);
console.log(`cli/dist/ui.mjs: ${kb} KB, ${dirs.size} packages bundled`);
