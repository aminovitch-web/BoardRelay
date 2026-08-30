import { access, copyFile, mkdir, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const distRoot = join(projectRoot, "dist");
const assetPairs = [
  ["extension/firefox/manifest.json", "manifest.json"],
  ["extension/firefox/content-loader.js", "content-loader.js"],
  ["extension/firefox/smoke-engine.html", "smoke-engine.html"],
  ["extension/firefox/smoke-engine.js", "smoke-engine.js"],
];

await mkdir(distRoot, { recursive: true });
for (const [source, destination] of assetPairs) {
  if (source === undefined || destination === undefined) {
    throw new Error("Invalid Firefox asset mapping");
  }
  await copyFile(join(projectRoot, source), join(distRoot, destination));
}

const manifestText = await readFile(join(distRoot, "manifest.json"), "utf8");
const manifest = JSON.parse(manifestText);
for (const declaration of manifest.content_scripts ?? []) {
  for (const scriptPath of declaration.js ?? []) {
    await access(join(distRoot, scriptPath));
  }
}
for (const scriptPath of manifest.background?.scripts ?? []) {
  await access(join(distRoot, scriptPath));
}

const exposedModules = new Set(
  (manifest.web_accessible_resources ?? [])
    .flatMap((declaration) => declaration.resources ?? []),
);
for (const modulePath of exposedModules) {
  await access(join(distRoot, modulePath));
}

const visitedModules = new Set();
const validateModuleGraph = async (absolutePath) => {
  const relativePath = relative(distRoot, absolutePath).replaceAll("\\", "/");
  if (relativePath.startsWith("../") || isAbsolute(relativePath)) {
    throw new Error(`Firefox module escapes dist/: ${absolutePath}`);
  }
  if (visitedModules.has(relativePath)) return;
  visitedModules.add(relativePath);
  await access(absolutePath);
  if (!exposedModules.has(relativePath)) {
    throw new Error(`Firefox module is not web-accessible: ${relativePath}`);
  }

  const source = await readFile(absolutePath, "utf8");
  const dynamicImports = [
    ...source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/gm),
  ];
  const dynamicImportTokens = [...source.matchAll(/\bimport\s*\(/gm)];
  if (dynamicImports.length !== dynamicImportTokens.length) {
    throw new Error(
      `Firefox runtime module contains a non-literal dynamic import: ${relativePath}`,
    );
  }
  const moduleSpecifiers = [
    ...source.matchAll(
      /^\s*import\s+(?:[^;]*?\sfrom\s*)?["']([^"']+)["'];?/gm,
    ),
    ...source.matchAll(
      /^\s*export\s+(?:\*|\{[^}]*\})\s+from\s+["']([^"']+)["'];?/gm,
    ),
    ...dynamicImports,
  ];
  for (const match of moduleSpecifiers) {
    const specifier = match[1];
    if (specifier === undefined) throw new Error(`Invalid import in ${relativePath}`);
    if (!specifier.startsWith(".")) {
      throw new Error(
        `Firefox runtime module contains an unresolved import: ${relativePath} -> ${specifier}`,
      );
    }
    await validateModuleGraph(resolve(dirname(absolutePath), specifier));
  }
};

await validateModuleGraph(join(distRoot, "extension/contentMain.js"));
console.log("Firefox extension ready in dist/");
