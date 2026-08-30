import { rm } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const distRoot = resolve(projectRoot, "dist");
const relativeTarget = relative(projectRoot, distRoot).replaceAll("\\", "/");

if (relativeTarget !== "dist" || isAbsolute(relativeTarget)) {
  throw new Error(`Refusing to clean unsafe dist path: ${distRoot}`);
}

await rm(distRoot, { recursive: true, force: true });
console.log("Clean dist/ ready for a fresh Firefox build.");
