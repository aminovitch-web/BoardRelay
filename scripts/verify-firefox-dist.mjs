import { access, readFile, readdir } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const distRoot = resolve(projectRoot, "dist");
const manifestPath = resolve(distRoot, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

if (manifest.manifest_version !== 3) {
  throw new Error("Firefox dist manifest is not Manifest V3");
}
for (const forbiddenKey of [
  "permissions",
  "host_permissions",
]) {
  if (Object.hasOwn(manifest, forbiddenKey)) {
    throw new Error(`Firefox dist adds forbidden manifest field: ${forbiddenKey}`);
  }
}

const extensionPagesCsp = manifest.content_security_policy?.extension_pages;
if (typeof extensionPagesCsp !== "string") {
  throw new Error("Firefox dist manifest is missing content_security_policy.extension_pages");
}
if (!/\bscript-src 'self' 'wasm-unsafe-eval'/.test(extensionPagesCsp)) {
  throw new Error("Firefox dist CSP must include script-src 'self' 'wasm-unsafe-eval'");
}
if (/'unsafe-eval'/.test(extensionPagesCsp)) {
  throw new Error("Firefox dist CSP must not include 'unsafe-eval'");
}
if (/\bhttps?:\/\//.test(extensionPagesCsp) || /\bwss?:\/\//.test(extensionPagesCsp)) {
  throw new Error("Firefox dist CSP must not include remote sources");
}

const exposedModules = new Set(
  (manifest.web_accessible_resources ?? [])
    .flatMap((declaration) => declaration.resources ?? []),
);
const visitedModules = new Set();
const forbiddenNetworkApis = [
  ["fetch", /\bfetch\s*\(/m],
  ["XMLHttpRequest", /\bXMLHttpRequest\b/m],
  ["WebSocket", /\bWebSocket\b/m],
  ["EventSource", /\bEventSource\b/m],
];

/**
 * Pre-built engine worker scripts are classic scripts (not ESM modules).
 * They use fetch() to load their companion WASM file from the same local
 * extension directory — not from any CDN or remote URL.
 * These files must be excluded from the ESM network API and import checks.
 */
const staticEngineResources = new Set([
  "engine/stockfish-18-lite-single.js",
  "engine/stockfish-18-lite-single.wasm",
]);
const engineWorkerFiles = new Set([
  "engine/stockfish-18-lite-single.js",
]);

function isEngineWorkerFile(relativePath) {
  return engineWorkerFiles.has(relativePath);
}

function moduleSpecifiers(source, relativePath, allowRuntimeLoader = false) {
  const dynamicImports = [
    ...source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/gm),
  ];
  const dynamicImportTokens = [...source.matchAll(/\bimport\s*\(/gm)];
  if (!allowRuntimeLoader && dynamicImports.length !== dynamicImportTokens.length) {
    throw new Error(
      `Firefox runtime module contains a non-literal dynamic import: ${relativePath}`,
    );
  }
  return [
    ...source.matchAll(
      /^\s*import\s+(?:[^;]*?\sfrom\s*)?["']([^"']+)["'];?/gm,
    ),
    ...source.matchAll(
      /^\s*export\s+(?:\*|\{[^}]*\})\s+from\s+["']([^"']+)["'];?/gm,
    ),
    ...dynamicImports,
  ].map((match) => match[1]);
}

function assertInsideDist(absolutePath) {
  const relativePath = relative(distRoot, absolutePath).replaceAll("\\", "/");
  if (
    relativePath === ""
    || relativePath.startsWith("../")
    || isAbsolute(relativePath)
  ) {
    throw new Error(`Firefox runtime path escapes dist/: ${absolutePath}`);
  }
  return relativePath;
}

async function validateRuntimeModule(absolutePath) {
  const relativePath = assertInsideDist(absolutePath);
  if (visitedModules.has(relativePath)) return;
  visitedModules.add(relativePath);
  await access(absolutePath);
  if (!exposedModules.has(relativePath)) {
    throw new Error(`Firefox runtime module is not exposed: ${relativePath}`);
  }

  const source = await readFile(absolutePath, "utf8");
  // Engine worker files are classic scripts, not ESM modules.
  // They are allowed to use fetch() for local WASM assets.
  if (!isEngineWorkerFile(relativePath)) {
    for (const [name, pattern] of forbiddenNetworkApis) {
      if (pattern.test(source)) {
        throw new Error(`Firefox runtime contains forbidden network API ${name}: ${relativePath}`);
      }
    }
  }
  for (const specifier of moduleSpecifiers(source, relativePath)) {
    if (typeof specifier !== "string" || !specifier.startsWith(".")) {
      throw new Error(`Firefox runtime module contains an unresolved import: ${relativePath} -> ${String(specifier)}`);
    }
    await validateRuntimeModule(resolve(dirname(absolutePath), specifier));
  }
}

await validateRuntimeModule(resolve(distRoot, "extension/contentMain.js"));
const backgroundScripts = manifest.background?.scripts ?? [];
for (const scriptPath of backgroundScripts) {
  const absolutePath = resolve(distRoot, scriptPath);
  await access(absolutePath);
  const source = await readFile(absolutePath, "utf8");
  for (const specifier of moduleSpecifiers(source, scriptPath)) {
    if (typeof specifier !== "string" || !specifier.startsWith(".")) {
      throw new Error(`Firefox background contains an unresolved import: ${scriptPath} -> ${String(specifier)}`);
    }
    const destination = resolve(dirname(absolutePath), specifier);
    assertInsideDist(destination);
    await access(destination);
  }
}
const actualExposure = [...visitedModules].sort();
const declaredExposure = [...exposedModules].sort();
const expectedExposure = [...new Set([
  ...visitedModules,
  ...staticEngineResources,
])].sort();
if (JSON.stringify(expectedExposure) !== JSON.stringify(declaredExposure)) {
  throw new Error([
    "Firefox runtime exposure mismatch",
    `reachable: ${expectedExposure.join(",")}`,
    `declared: ${declaredExposure.join(",")}`,
  ].join("\n"));
}

const loaderPath = resolve(distRoot, "content-loader.js");
const loader = await readFile(loaderPath, "utf8");
if (/^\s*(?:import|export)\s/m.test(loader)) {
  throw new Error("Firefox classic loader contains static module syntax");
}
if (!/import\s*\(\s*(?:browser|chrome)\.runtime\.getURL\(/m.test(loader)) {
  throw new Error("Firefox classic loader does not resolve its local ESM entry");
}

async function collectJavaScriptFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolutePath = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectJavaScriptFiles(absolutePath));
    else if (entry.isFile() && entry.name.endsWith(".js")) files.push(absolutePath);
  }
  return files;
}

for (const absolutePath of await collectJavaScriptFiles(distRoot)) {
  if (absolutePath === loaderPath) continue;
  const relativePath = assertInsideDist(absolutePath);
  // Engine worker files are classic scripts, not ESM modules.
  // Skip ESM import graph analysis for them.
  if (isEngineWorkerFile(relativePath)) continue;
  const source = await readFile(absolutePath, "utf8");
  for (const specifier of moduleSpecifiers(source, relativePath)) {
    if (typeof specifier !== "string" || !specifier.startsWith(".")) {
      throw new Error(`Firefox dist contains an unresolved import: ${relativePath} -> ${String(specifier)}`);
    }
    const destination = resolve(dirname(absolutePath), specifier);
    assertInsideDist(destination);
    await access(destination);
  }
}

const chessRuntimePath = resolve(distRoot, "chess/chessJs.js");
await access(resolve(distRoot, "smoke-engine.html"));
await access(resolve(distRoot, "smoke-engine.js"));
await access(resolve(distRoot, "chess/chess.js-LICENSE.txt"));
const chessRuntime = await import(
  `${pathToFileURL(chessRuntimePath).href}?boardrelay-verify=${Date.now()}`
);
if (typeof chessRuntime.Chess !== "function") {
  throw new Error("Vendored chess.js does not export Chess");
}
const chess = new chessRuntime.Chess();
chess.move({ from: "e2", to: "e4" });
if (chess.history().join(",") !== "e4" || chess.turn() !== "b") {
  throw new Error("Vendored chess.js post-build transition smoke failed");
}

// Verify Stockfish engine assets are present in dist/engine/
const engineDir = resolve(distRoot, "engine");
const requiredEngineAssets = [
  "stockfish-18-lite-single.js",
  "stockfish-18-lite-single.wasm",
  "stockfish-GPLv3-COPYING.txt",
];
for (const asset of requiredEngineAssets) {
  try {
    await access(resolve(engineDir, asset));
  } catch {
    throw new Error(`Missing Stockfish engine asset in dist/engine/: ${asset}`);
  }
}

// Verify the vendored Stockfish worker keeps its original basename so its local
// WASM lookup stays consistent inside the extension.
const workerSource = await readFile(resolve(engineDir, "stockfish-18-lite-single.js"), "utf8");
if (!workerSource.includes("Stockfish.js 18")) {
  throw new Error("dist/engine/stockfish-18-lite-single.js does not appear to be Stockfish 18");
}
if (workerSource.includes("fetch(") && !workerSource.includes("same-origin")) {
  throw new Error("Vendored Stockfish worker no longer appears limited to same-origin local fetch");
}

const packageJson = JSON.parse(await readFile(resolve(projectRoot, "package.json"), "utf8"));
const runtimeDependencies = Object.keys(packageJson.dependencies ?? {}).sort();
if (JSON.stringify(runtimeDependencies) !== JSON.stringify(["chess.js"])) {
  throw new Error(`Unexpected runtime dependencies: ${runtimeDependencies.join(",")}`);
}

console.log("Firefox dist verification passed.");
