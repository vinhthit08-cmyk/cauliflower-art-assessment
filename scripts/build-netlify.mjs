import { mkdir, rm, copyFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const site = join(root, "site");
const files = ["index.html", "styles.css", "app.js", "README.md", ".nojekyll"];

await rm(site, { recursive: true, force: true });
await mkdir(site, { recursive: true });

for (const file of files) {
  await copyFile(join(root, file), join(site, file));
}
