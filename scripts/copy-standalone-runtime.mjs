import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceModules = path.join(projectRoot, "node_modules");
const targetModules = path.join(projectRoot, "dist", "standalone", "node_modules");
const roots = ["react", "react-dom", "react-server-dom-webpack", "ws"];
const copied = new Set();

function packageDirectory(base, packageName) {
  return path.join(base, ...packageName.split("/"));
}

async function copyPackage(packageName, optional = false) {
  if (copied.has(packageName)) return;
  copied.add(packageName);

  const source = packageDirectory(sourceModules, packageName);
  const destination = packageDirectory(targetModules, packageName);
  let manifest;
  try {
    manifest = JSON.parse(await readFile(path.join(source, "package.json"), "utf8"));
  } catch (error) {
    if (optional) return;
    throw new Error(`缺少桌面运行依赖 ${packageName}: ${error.message}`);
  }

  await mkdir(path.dirname(destination), { recursive: true });
  await cp(source, destination, { recursive: true, force: true, dereference: true });

  for (const dependency of Object.keys(manifest.dependencies || {})) {
    await copyPackage(dependency);
  }
  for (const dependency of Object.keys(manifest.optionalDependencies || {})) {
    await copyPackage(dependency, true);
  }
}

await mkdir(targetModules, { recursive: true });
for (const packageName of roots) await copyPackage(packageName);

const launcherPath = path.join(projectRoot, "dist", "standalone", "server.js");
let launcher = await readFile(launcherPath, "utf8");
if (launcher.includes("import.meta.dirname")) {
  launcher = launcher
    .replace(
      'import { join } from "node:path";',
      'import { join } from "node:path";\nimport { fileURLToPath } from "node:url";',
    )
    .replaceAll(
      "import.meta.dirname",
      'fileURLToPath(new URL(".", import.meta.url))',
    );
}
const standaloneStart = `const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const host = process.env.HOST ?? "0.0.0.0";

startProdServer({
  port,
  host,
  outDir: join(fileURLToPath(new URL(".", import.meta.url)), "dist"),
}).catch((error) => {
  console.error("[vinext] Failed to start standalone server");
  console.error(error);
  process.exit(1);
});`;
const embeddedStart = `export function startPrismStandaloneServer(options = {}) {
  const configuredPort = options.port ?? process.env.PORT ?? "3000";
  const port = Number.parseInt(String(configuredPort), 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(\`Invalid PRISM standalone port: \${configuredPort}\`);
  }
  const configuredHost = options.host ?? process.env.HOST ?? "0.0.0.0";
  const host = typeof configuredHost === "string" && configuredHost.trim() ? configuredHost.trim() : "0.0.0.0";
  return startProdServer({
    port,
    host,
    outDir: join(fileURLToPath(new URL(".", import.meta.url)), "dist"),
  });
}

if (process.env.PRISM_H3_EMBEDDED_SERVER !== "1") {
  startPrismStandaloneServer().catch((error) => {
    console.error("[vinext] Failed to start standalone server");
    console.error(error);
    process.exit(1);
  });
}`;
if (!launcher.includes("startPrismStandaloneServer")) {
  if (!launcher.includes(standaloneStart)) {
    throw new Error("桌面 standalone 启动器结构不符合预期，拒绝生成运行时");
  }
  launcher = launcher.replace(standaloneStart, embeddedStart);
}
await writeFile(launcherPath, launcher, "utf8");
console.log(`[desktop] standalone runtime bundled: ${[...copied].join(", ")}`);
