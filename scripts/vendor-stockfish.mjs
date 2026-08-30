/**
 * BoardRelay build script: vendor Stockfish engine assets.
 *
 * Copies the pre-reviewed stockfish-18-lite-single.js and its companion
 * stockfish-18-lite-single.wasm file from the stockfish devDependency into
 * dist/engine/ without renaming them, so the worker's own local WASM lookup
 * remains valid inside the extension.
 *
 * It also copies the Stockfish worker host diagnostic wrapper script into
 * dist/engine/stockfish-worker-host.js.
 *
 * The worker JS file is a classic script (not an ESM module) that loads its
 * companion WASM from the same extension directory. This is a purely local
 * fetch: no CDN, no remote URL.
 *
 * Pinned version: 18.0.8 (GPLv3 — licence notice copied to dist/engine/).
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EXPECTED_STOCKFISH_VERSION = "18.0.8";
const EXPECTED_STOCKFISH_LICENSE = "GPL-3.0";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const stockfishPackageRoot = resolve(projectRoot, "node_modules/stockfish");
const stockfishPackageJsonPath = resolve(stockfishPackageRoot, "package.json");
const stockfishPackageJson = JSON.parse(
  await readFile(stockfishPackageJsonPath, "utf8"),
);

if (
  stockfishPackageJson.name !== "stockfish" ||
  stockfishPackageJson.version !== EXPECTED_STOCKFISH_VERSION
) {
  throw new Error(
    `Expected stockfish@${EXPECTED_STOCKFISH_VERSION}, found ${String(stockfishPackageJson.name)}@${String(stockfishPackageJson.version)}`,
  );
}
if (stockfishPackageJson.license !== EXPECTED_STOCKFISH_LICENSE) {
  throw new Error(
    `Unexpected stockfish license: expected ${EXPECTED_STOCKFISH_LICENSE}, found ${String(stockfishPackageJson.license)}`,
  );
}

const destDir = resolve(projectRoot, "dist/engine");
await mkdir(destDir, { recursive: true });

// 1. Copy WASM binary and License unmodified.
await copyFile(
  resolve(stockfishPackageRoot, "bin/stockfish-18-lite-single.wasm"),
  resolve(destDir, "stockfish-18-lite-single.wasm"),
);
await copyFile(
  resolve(stockfishPackageRoot, "Copying.txt"),
  resolve(destDir, "stockfish-GPLv3-COPYING.txt"),
);

// 2. Copy the Stockfish worker host diagnostic wrapper.
await copyFile(
  resolve(projectRoot, "extension/firefox/stockfish-worker-host.js"),
  resolve(destDir, "stockfish-worker-host.js"),
);

// 3. Read stockfish worker JS, apply Firefox extension WASM compatibility patch, and write to dist/engine/.
const workerJsOriginal = await readFile(
  resolve(stockfishPackageRoot, "bin/stockfish-18-lite-single.js"),
  "utf8",
);

const targetInstantiate = 'instantiateWasm:function(n,t){var e=i();return a(u,e).then(function(e){return WebAssembly.instantiateStreaming(e,n)}).then(function(e){return t(e.instance,e.module),e.instance.exports}).catch(function(e){throw console.error("WASM streaming failed:",e),e})}';
const patchedInstantiate = 'instantiateWasm:function(n,t){var e=i();return a(u,e).then(function(e){return WebAssembly.instantiateStreaming(e,n)}).then(function(e){return t(e.instance,e.module),e.instance.exports}).catch(function(err){return fetch(u,{credentials:"same-origin"}).then(function(r){if(!r.ok)throw new Error("Local WASM fetch failed: "+r.status);return r.arrayBuffer()}).then(function(b){return WebAssembly.instantiate(b,n)}).then(function(r){return t(r.instance,r.module),r.instance.exports})})}';

const targetResponseHeaders = 'r=new Headers(e.headers),new Response(t,{status:e.status,statusText:e.statusText,headers:r})';
const patchedResponseHeaders = 'r=new Headers(e.headers);try{r.set("content-type","application/wasm")}catch(_){};new Response(t,{status:e.status,statusText:e.statusText,headers:r})';

if (!workerJsOriginal.includes(targetInstantiate)) {
  throw new Error("Could not find expected instantiateWasm target in Stockfish worker source");
}
if (!workerJsOriginal.includes(targetResponseHeaders)) {
  throw new Error("Could not find expected response headers target in Stockfish worker source");
}

const workerJsPatched = workerJsOriginal
  .replace(targetInstantiate, patchedInstantiate)
  .replace(targetResponseHeaders, patchedResponseHeaders);

await writeFile(
  resolve(destDir, "stockfish-18-lite-single.js"),
  workerJsPatched,
  "utf8",
);

console.log("Stockfish engine assets vendored and patched for Firefox extension compatibility in dist/engine/");
