import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import test from "node:test";

interface FirefoxContentScriptManifest {
  readonly matches: readonly string[];
  readonly js: readonly string[];
  readonly run_at?: string;
  readonly all_frames?: boolean;
}

interface FirefoxManifest {
  readonly manifest_version: number;
  readonly name: string;
  readonly version: string;
  readonly content_scripts: readonly FirefoxContentScriptManifest[];
  readonly background?: {
    readonly scripts?: readonly string[];
    readonly type?: string;
  };
  readonly content_security_policy?: {
    readonly extension_pages?: string;
    readonly sandbox?: string;
  };
  readonly permissions?: readonly string[];
  readonly host_permissions?: readonly string[];
  readonly web_accessible_resources?: readonly {
    readonly resources: readonly string[];
    readonly matches: readonly string[];
  }[];
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function runtimeModuleGraph(entryPath: string): ReadonlySet<string> {
  const sourceRoot = resolve("src");
  const visited = new Set<string>();
  const resources = new Set<string>();

  const visit = (sourcePath: string): void => {
    if (visited.has(sourcePath)) return;
    visited.add(sourcePath);
    resources.add(
      relative(sourceRoot, sourcePath)
        .replaceAll("\\", "/")
        .replace(/\.ts$/, ".js"),
    );

    const source = readFileSync(sourcePath, "utf8");
    const imports = source.matchAll(
      /^\s*import\s+(?!type\b)(?:[^;]*?\sfrom\s*)?["'](\.[^"']+)["'];/gm,
    );
    for (const match of imports) {
      const specifier = match[1];
      if (specifier === undefined) throw new Error(`Invalid import in ${sourcePath}`);
      visit(resolve(dirname(sourcePath), specifier.replace(/\.js$/, ".ts")));
    }
  };

  visit(resolve(entryPath));
  return resources;
}

test("declares a minimal Firefox Manifest V3 content script for Chess.com", () => {
  const manifest = readJson<FirefoxManifest>("extension/firefox/manifest.json");

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, "BoardRelay");
  assert.equal(manifest.version, "0.1.1");
  assert.deepEqual(manifest.content_scripts, [{
    matches: ["https://www.chess.com/*"],
    js: ["content-loader.js"],
    run_at: "document_idle",
    all_frames: false,
  }]);
  assert.deepEqual(manifest.background, {
    scripts: ["extension/engineHostBackground.js"],
    type: "module",
  });
  assert.deepEqual(manifest.content_security_policy, {
    extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'",
  });
  assert.deepEqual(manifest.web_accessible_resources, [{
    resources: [
      "extension/contentMain.js",
      "extension/contentBootstrap.js",
      "extension/ChessComOnlineLifecycle.js",
      "extension/gameContext.js",
      "chess/ChessGameState.js",
      "chess/ChessHistoryReconstructor.js",
      "chess/chessBoardProjection.js",
      "chess/chessDiagnostics.js",
      "chess/chessJs.js",
      "chess/chessReconstructionDiagnostics.js",
      "chess/chessTransitionMatcher.js",
      "chesscom/ChessComOnlineAdapter.js",
      "chesscom/boardReader.js",
      "chesscom/capturedPiecesReader.js",
      "chesscom/clockObserver.js",
      "chesscom/clockReader.js",
      "chesscom/moveHistoryObserver.js",
      "chesscom/moveHistoryReader.js",
      "chesscom/moveObserver.js",
      "chesscom/onlineDiagnostics.js",
      "chesscom/playerContextReader.js",
      "chesscom/playerDiagnostics.js",
      "chesscom/selectors.js",
      "chesscom/squareParser.js",
      "diagnostics/lifecycleDiagnostics.js",
      "diagnostics/logger.js",
      "diagnostics/monotonicTime.js",
      "engine/engineDiagnostics.js",
      "engine/engineHostProtocol.js",
      "engine/engineTypes.js",
      "engine/runtimeEngineController.js",
      "engine/modeGuard.js",
      "engine/stockfish-18-lite-single.js",
      "engine/stockfish-18-lite-single.wasm",
      "game/boardSnapshot.js",
      "game/diffBoardSnapshots.js",
      "overlay/overlayController.js",
      "overlay/overlayTypes.js",
    ],
    matches: ["https://www.chess.com/*"],
  }]);
  assert.equal(manifest.permissions, undefined);
  assert.equal(manifest.host_permissions, undefined);
});

test("keeps Firefox MV3 CSP minimal and WebAssembly-enabled for extension pages", () => {
  const manifest = readJson<FirefoxManifest>("extension/firefox/manifest.json");
  const policy = manifest.content_security_policy?.extension_pages ?? "";

  assert.match(policy, /\bscript-src 'self' 'wasm-unsafe-eval'/);
  assert.doesNotMatch(policy, /'unsafe-eval'/);
  assert.doesNotMatch(policy, /\bhttps?:\/\//);
  assert.doesNotMatch(policy, /\bwss?:\/\//);
  assert.doesNotMatch(policy, /\*/);
});

test("uses a classic loader for the compiled ESM content entry", () => {
  const loader = readFileSync("extension/firefox/content-loader.js", "utf8");

  assert.doesNotMatch(loader, /^\s*(?:import|export)\s/m);
  assert.match(loader, /import\s*\(/);
  assert.match(loader, /browser\.runtime\.getURL\("extension\/contentMain\.js"\)/);
  assert.match(loader, /\[BoardRelay\] Startup failed/);
});

test("exposes exactly the reachable ESM graph to Chess.com", () => {
  const manifest = readJson<FirefoxManifest>("extension/firefox/manifest.json");
  const declared = new Set(
    manifest.web_accessible_resources?.flatMap((entry) => entry.resources) ?? [],
  );
  const reachable = runtimeModuleGraph("src/extension/contentMain.ts");
  const expected = new Set([
    ...reachable,
    "engine/stockfish-18-lite-single.js",
    "engine/stockfish-18-lite-single.wasm",
  ]);

  assert.deepEqual([...declared].sort(), [...expected].sort());
  assert.deepEqual(
    manifest.web_accessible_resources?.map((entry) => entry.matches),
    [["https://www.chess.com/*"]],
  );
});

test("keeps package and Firefox artifact versions aligned", () => {
  const packageJson = readJson<{ readonly version: string }>("package.json");
  const manifest = readJson<FirefoxManifest>("extension/firefox/manifest.json");

  assert.equal(packageJson.version, "0.1.1");
  assert.equal(packageJson.version, manifest.version);
});

test("builds TypeScript and copies Firefox entry assets into dist", () => {
  const packageJson = readJson<{
    readonly scripts: Readonly<Record<string, string>>;
  }>("package.json");
  const copier = readFileSync("scripts/copy-firefox-assets.mjs", "utf8");
  const cleaner = readFileSync("scripts/clean-dist.mjs", "utf8");
  const verifier = readFileSync("scripts/verify-firefox-dist.mjs", "utf8");

  assert.equal(packageJson.scripts["build:clean"], "node scripts/clean-dist.mjs");
  assert.equal(packageJson.scripts["build:types"], "tsc -p tsconfig.build.json");
  assert.equal(
    packageJson.scripts["build:chess-runtime"],
    "node scripts/copy-chess-runtime.mjs",
  );
  assert.equal(
    packageJson.scripts["build:engine-assets"],
    "node scripts/vendor-stockfish.mjs",
  );
  assert.equal(packageJson.scripts["build:firefox"], "node scripts/copy-firefox-assets.mjs");
  assert.equal(
    packageJson.scripts["build:verify"],
    "node scripts/verify-firefox-dist.mjs",
  );
  assert.equal(
    packageJson.scripts.build,
    "npm run build:clean && npm run build:types && npm run build:chess-runtime && npm run build:engine-assets && npm run build:firefox && npm run build:verify",
  );
  assert.match(cleaner, /Refusing to clean unsafe dist path/);
  assert.match(cleaner, /recursive: true/);
  assert.match(copier, /extension\/firefox\/manifest\.json/);
  assert.match(copier, /extension\/firefox\/content-loader\.js/);
  assert.match(copier, /extension\/firefox\/smoke-engine\.html/);
  assert.match(copier, /extension\/firefox\/smoke-engine\.js/);
  assert.match(copier, /manifest\.background\?\.scripts/);
  assert.match(copier, /manifest\.content_scripts/);
  assert.match(verifier, /Firefox dist verification passed/);
  assert.match(verifier, /pathToFileURL/);
  assert.match(verifier, /unresolved import/);
  assert.match(verifier, /non-literal dynamic import/);
  assert.match(verifier, /runtime exposure mismatch/);
  assert.match(verifier, /Firefox background contains an unresolved import/);
  assert.match(verifier, /forbidden network API/);
  assert.match(verifier, /permissions/);
  assert.match(verifier, /wasm-unsafe-eval/);
  assert.match(verifier, /unsafe-eval/);
});

test("pins and vendors the reviewed chess.js runtime for Firefox", () => {
  const packageJson = readJson<{
    readonly dependencies?: Readonly<Record<string, string>>;
    readonly scripts: Readonly<Record<string, string>>;
  }>("package.json");

  assert.equal(packageJson.dependencies?.["chess.js"], "1.4.0");
  assert.equal(existsSync("src/chess/chessJs.ts"), true);
  assert.equal(existsSync("scripts/copy-chess-runtime.mjs"), true);
  assert.equal(
    packageJson.scripts.build,
    "npm run build:clean && npm run build:types && npm run build:chess-runtime && npm run build:engine-assets && npm run build:firefox && npm run build:verify",
  );
  assert.match(
    readFileSync("src/chess/chessJs.ts", "utf8"),
    /^export \{ Chess \} from "chess\.js";/,
  );
  const vendorScript = readFileSync("scripts/copy-chess-runtime.mjs", "utf8");
  assert.match(vendorScript, /EXPECTED_VERSION = "1\.4\.0"/);
  assert.match(vendorScript, /static import/);
  assert.match(vendorScript, /dynamic import/);
  assert.match(vendorScript, /chess\.js-LICENSE\.txt/);
  assert.match(vendorScript, /pathToFileURL/);
  assert.match(vendorScript, /Vendored chess\.js smoke failed/);
});

test("pins and vendors the reviewed Stockfish worker assets for Firefox", () => {
  const packageJson = readJson<{
    readonly devDependencies?: Readonly<Record<string, string>>;
    readonly dependencies?: Readonly<Record<string, string>>;
    readonly scripts: Readonly<Record<string, string>>;
  }>("package.json");
  const vendorScript = readFileSync("scripts/vendor-stockfish.mjs", "utf8");
  const verifier = readFileSync("scripts/verify-firefox-dist.mjs", "utf8");

  assert.equal(packageJson.devDependencies?.stockfish, "^18.0.8");
  assert.equal(packageJson.dependencies?.["chess.js"], "1.4.0");
  assert.equal(
    packageJson.scripts["build:engine-assets"],
    "node scripts/vendor-stockfish.mjs",
  );
  assert.match(vendorScript, /EXPECTED_STOCKFISH_VERSION = "18\.0\.8"/);
  assert.match(vendorScript, /EXPECTED_STOCKFISH_LICENSE = "GPL-3\.0"/);
  assert.match(vendorScript, /stockfish-18-lite-single\.js/);
  assert.match(vendorScript, /stockfish-18-lite-single\.wasm/);
  assert.match(vendorScript, /stockfish-GPLv3-COPYING\.txt/);
  assert.match(verifier, /stockfish-18-lite-single\.js/);
  assert.match(verifier, /stockfish-18-lite-single\.wasm/);
  assert.match(verifier, /same-origin local fetch/);
  assert.match(verifier, /Unexpected runtime dependencies/);
});
