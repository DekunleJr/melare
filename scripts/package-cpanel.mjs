/*
 *   npm run package:cpanel                     build and create deploy.zip
 *   npm run package:cpanel -- --with-uploads   also include this computer's public photos
 *
 * Builds the site on this computer and assembles everything a cPanel "Node.js App"
 * needs into deploy/ and deploy.zip. See DEPLOY-KRYSTAL.md.
 */
import { execFileSync, execSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";

const root = realpathSync.native(process.cwd());
const standalone = path.join(root, ".next", "standalone");
const out = path.join(root, "deploy");
const zip = path.join(root, "deploy.zip");
const modules = path.join(root, "node_modules");
// Windows' own tar writes normal zip files; Git Bash's tar cannot.
const tar =
  process.platform === "win32"
    ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
    : "tar";

function fail(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

// ---------- 1. Check the address, then build ----------

// The build below loads the environment files itself, so keep a clean copy.
// The database address points nowhere on purpose: no content from this computer can
// end up in the package, and a page that tried to read data now would fail the build.
const buildEnv = {
  ...process.env,
  BUILD_TARGET: "cpanel",
  DATABASE_URL: "mysql://build:build@127.0.0.1:1/no_database_during_build",
};
nextEnv.loadEnvConfig(root, false, { info: () => {}, error: console.error });
const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
if (!/^https:\/\/(?!localhost|127\.)[^/\s]+\/?$/.test(site)) {
  fail(
    `NEXT_PUBLIC_SITE_URL is "${site}".\n` +
      "It is built into the site, so create .env.production.local containing your real address:\n" +
      "  NEXT_PUBLIC_SITE_URL=https://www.yourdomain.co.uk",
  );
}
console.log(`Building for ${site}...`);
rmSync(out, { recursive: true, force: true });
// Nothing saved by an earlier build may be reused.
rmSync(path.join(root, ".next", "cache"), { recursive: true, force: true });
rmSync(standalone, { recursive: true, force: true });
rmSync(zip, { force: true });
const build = spawnSync(
  process.execPath,
  [path.join(modules, "next", "dist", "bin", "next"), "build"],
  { cwd: root, env: buildEnv, stdio: "inherit" },
);
if (build.status !== 0) fail("The build failed, so no package was made.");

// ---------- 2. Copy the server and its files ----------

const linked = path.join(standalone, ".next", "node_modules");
cpSync(standalone, out, {
  recursive: true,
  filter: (source) => path.resolve(source) !== linked,
});
cpSync(path.join(root, ".next", "static"), path.join(out, ".next", "static"), { recursive: true });
cpSync(path.join(root, "public"), path.join(out, "public"), { recursive: true });
cpSync(path.join(root, "drizzle"), path.join(out, "drizzle"), { recursive: true });
// Notes for whoever edits the site, including sample item names: not for visitors.
rmSync(path.join(out, "public", "images", "CREDITS.md"), { force: true });

// Next links some packages to a folder on this computer. Replace links with real copies.
if (existsSync(linked)) {
  const copyLinks = (from, to) => {
    for (const name of readdirSync(from)) {
      const source = path.join(from, name);
      // A scope folder such as "@name" holds the links one level further down.
      if (name.startsWith("@") && !lstatSync(source).isSymbolicLink()) {
        copyLinks(source, path.join(to, name));
        continue;
      }
      cpSync(realpathSync(source), path.join(to, name), { recursive: true, dereference: true });
    }
  };
  copyLinks(linked, path.join(out, ".next", "node_modules"));
}

// Secrets, live photos and backups must never be shipped (or overwrite the server's).
for (const name of readdirSync(out)) {
  if (name.startsWith(".env") || name === "storage" || name === "backups") {
    rmSync(path.join(out, name), { recursive: true, force: true });
  }
}

// ---------- 3. Swap this computer's image library for the Linux one ----------

const outImg = path.join(out, "node_modules", "@img");
for (const name of existsSync(outImg) ? readdirSync(outImg) : []) {
  if (/win32|darwin/.test(name)) rmSync(path.join(outImg, name), { recursive: true, force: true });
}
const sharp = readJson(path.join(modules, "sharp", "package.json"));
const cache = path.join(modules, ".cache", "cpanel");
mkdirSync(cache, { recursive: true });
for (const name of ["@img/sharp-linux-x64", "@img/sharp-libvips-linux-x64"]) {
  const version = sharp.optionalDependencies?.[name];
  if (!version || !/^[\w.-]+$/.test(version)) fail(`Could not tell which version of ${name} to use.`);
  const archive = path.join(cache, `${name.slice(1).replace("/", "-")}-${version}.tgz`);
  if (!existsSync(archive)) {
    console.log(`Downloading ${name} ${version}...`);
    execSync(`npm pack ${name}@${version} --pack-destination "${cache}" --silent`, {
      stdio: "inherit",
    });
  }
  const target = path.join(out, "node_modules", ...name.split("/"));
  mkdirSync(target, { recursive: true });
  execFileSync(tar, ["-xzf", archive, "-C", target, "--strip-components=1"], { stdio: "inherit" });
}

// ---------- 4. Packages the start-up file needs to update the database ----------

const copied = new Set();
function copyPackage(name, from) {
  let dir = from;
  let found = path.join(dir, "node_modules", name);
  while (!existsSync(path.join(found, "package.json"))) {
    if (dir === root) fail(`The package "${name}" is not installed. Run npm install.`);
    dir = path.dirname(dir);
    found = path.join(dir, "node_modules", name);
  }
  if (copied.has(found)) return;
  copied.add(found);
  cpSync(found, path.join(out, path.relative(root, found)), { recursive: true });
  for (const dependency of Object.keys(readJson(path.join(found, "package.json")).dependencies ?? {})) {
    copyPackage(dependency, found);
  }
}
copyPackage("mysql2", root);
copyPackage("drizzle-orm", root);

// ---------- 5. Start-up files ----------

cpSync(path.join(root, "scripts", "cpanel", "app.js"), path.join(out, "app.js"));
// Everything needed is already inside node_modules, so list no dependencies:
// "Run NPM Install" in cPanel must not be used.
const { name, version } = readJson(path.join(root, "package.json"));
writeFileSync(
  path.join(out, "package.json"),
  `${JSON.stringify({ name, version, private: true, scripts: { start: "node app.js" }, engines: { node: ">=20.9.0" } }, null, 2)}\n`,
);

if (process.argv.includes("--with-uploads")) {
  const uploads = path.join(root, "storage", "uploads");
  if (existsSync(uploads)) {
    cpSync(uploads, path.join(out, "storage", "uploads"), { recursive: true });
    console.log("Included the public photos from storage/uploads.");
  }
}

// ---------- 6. Zip ----------

if (process.platform === "win32") {
  execFileSync(tar, ["-a", "-c", "-f", zip, "-C", out, "."], { stdio: "inherit" });
} else {
  execFileSync("zip", ["-qr", zip, "."], { cwd: out, stdio: "inherit" });
}
const megabytes = (lstatSync(zip).size / 1024 / 1024).toFixed(1);
console.log(`\nCreated deploy.zip (${megabytes} MB). Upload it to the cPanel app folder and extract it.`);
