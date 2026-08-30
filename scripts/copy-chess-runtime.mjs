import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const EXPECTED_VERSION = "1.4.0";
const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const packageRoot = resolve(projectRoot, "node_modules/chess.js");
const packageJsonPath = resolve(packageRoot, "package.json");
const packageJson = JSON.parse(await readFile(packageJsonPath, "utf8"));

if (packageJson.name !== "chess.js" || packageJson.version !== EXPECTED_VERSION) {
  throw new Error(
    `Expected chess.js ${EXPECTED_VERSION}, received ${String(packageJson.version)}`,
  );
}
if (packageJson.license !== "BSD-2-Clause") {
  throw new Error(`Unexpected chess.js license: ${String(packageJson.license)}`);
}
if (Object.keys(packageJson.dependencies ?? {}).length !== 0) {
  throw new Error("The reviewed chess.js runtime must not gain dependencies");
}

const modulePath = packageJson.module;
if (
  typeof modulePath !== "string" ||
  modulePath.length === 0 ||
  isAbsolute(modulePath) ||
  /^[a-z][a-z\d+.-]*:/i.test(modulePath)
) {
  throw new Error(`Invalid chess.js ESM entry: ${String(modulePath)}`);
}

const moduleSourcePath = resolve(packageRoot, modulePath);
const moduleRelativePath = relative(packageRoot, moduleSourcePath);
if (
  moduleRelativePath === "" ||
  moduleRelativePath.startsWith("..") ||
  isAbsolute(moduleRelativePath)
) {
  throw new Error(`chess.js ESM entry escapes its package: ${modulePath}`);
}

const moduleSource = await readFile(moduleSourcePath, "utf8");
const forbiddenModuleSyntax = [
  ["static import", /^\s*import(?:\s|["'])/m],
  ["dynamic import", /\bimport\s*\(/m],
  ["re-export", /^\s*export\s+(?:\*|\{[^}]*\})\s+from\s+["']/m],
];
for (const [description, pattern] of forbiddenModuleSyntax) {
  if (pattern.test(moduleSource)) {
    throw new Error(`chess.js ESM entry contains a ${description}`);
  }
}
if (!/^\s*export\s+\{[^}]*\bChess\b[^}]*\};?\s*$/m.test(moduleSource)) {
  throw new Error("chess.js ESM entry does not export Chess");
}

const wrapperSource = await readFile(
  resolve(projectRoot, "src/chess/chessJs.ts"),
  "utf8",
);
const expectedWrapperSource = [
  'export { Chess } from "chess.js";',
  "export type {",
  "  Color as ChessJsColor,",
  "  Move as ChessJsMove,",
  "  PieceSymbol as ChessJsPieceSymbol,",
  "  Square as ChessJsSquare,",
  '} from "chess.js";',
  "",
].join("\n");
if (wrapperSource.replaceAll("\r\n", "\n") !== expectedWrapperSource) {
  throw new Error("src/chess/chessJs.ts must remain a pure chess.js facade");
}

const destinationRoot = resolve(projectRoot, "dist/chess");
await mkdir(destinationRoot, { recursive: true });
const destinationPath = resolve(destinationRoot, "chessJs.js");
const vendoredSource = moduleSource.replace(
  /\r?\n\/\/# sourceMappingURL=.*?\s*$/,
  "\n",
);
await writeFile(destinationPath, vendoredSource, "utf8");
await rm(resolve(destinationRoot, "chessJs.js.map"), { force: true });
await copyFile(
  resolve(packageRoot, "LICENSE"),
  resolve(destinationRoot, "chess.js-LICENSE.txt"),
);

try {
  const runtime = await import(
    `${pathToFileURL(destinationPath).href}?boardrelay-build=${Date.now()}`
  );
  if (typeof runtime.Chess !== "function") {
    throw new Error("Chess export is not a constructor");
  }

  const normal = new runtime.Chess();
  normal.move({ from: "e2", to: "e4" });
  if (normal.history().join(",") !== "e4") {
    throw new Error("normal move vector failed");
  }

  const castle = new runtime.Chess(
    "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1",
  );
  castle.move({ from: "e1", to: "g1" });
  if (castle.get("g1")?.type !== "k" || castle.get("f1")?.type !== "r") {
    throw new Error("castling vector failed");
  }

  const enPassant = new runtime.Chess(
    "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1",
  );
  enPassant.move({ from: "e5", to: "d6" });
  if (enPassant.get("d6")?.type !== "p" || enPassant.get("d5") !== undefined) {
    throw new Error("en-passant vector failed");
  }

  const promotion = new runtime.Chess(
    "4k3/P7/8/8/8/8/8/4K3 w - - 0 1",
  );
  promotion.move({ from: "a7", to: "a8", promotion: "n" });
  if (promotion.get("a8")?.type !== "n") {
    throw new Error("promotion vector failed");
  }
} catch (cause) {
  const message = cause instanceof Error ? cause.message : String(cause);
  throw new Error(`Vendored chess.js smoke failed: ${message}`);
}
