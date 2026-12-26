import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import manifest from "../package.json" with { type: "json" };

const cwd = mkdtempSync(join(tmpdir(), "pressure-consumer-"));
const run = (file, args, dir = cwd) => execFileSync(file, args, { cwd: dir, encoding: "utf8" });
const npm = (args, dir) => run(process.execPath, [process.env.npm_execpath, ...args], dir);

// Scan the actual archive entries, including declarations, assets and metadata.
const forbidden = [
  /(?:^|[^\w])(?:[a-z]:[\\/]|[\\/](?:home|users|workspaces?|root|private|var[\\/]folders|tmp|opt|mnt)(?:[\\/]|\b))/im,
  /(?:file:\/\/|localhost:\d+\/\.env|\.npmrc\b|(?:^|\/)\.env\b)/im,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:gh[pousr]_|github_pat_|npm_|sk-|xox[baprs]-)[\w-]{16,}/,
  /\b(?:AKIA|ASIA)[A-Z\d]{16}\b/,
  /(?:api[_-]?key|secret|password|passphrase|token|authorization)["']?\s*[:=]\s*["'`]?[^\s"'`},]{4,}/i,
  /https?:\/\/[^/\s]+:[^/\s]+@/i,
  /\bBearer\s+[\w.-]{12,}/i,
];
try {
  npm(["pack", "--pack-destination", cwd, "--silent"], process.cwd());
  const archives = readdirSync(cwd).filter((file) => file.endsWith(".tgz"));
  assert.equal(archives.length, 1);
  const archive = archives[0];
  const files = run("tar", ["-tzf", archive]).trim().split("\n");
  for (const file of files) {
    assert.match(
      file,
      /^package\/(?:dist\/[\w.-]+\.(?:js|d.ts)|public\/[\w.-]+\.(?:js|css|html)|package.json|LICENSE|README.md)$/,
    );
    const contents = run("tar", ["-xOzf", archive, file]);
    assert.ok(
      !forbidden.some((pattern) => pattern.test(`${file}\n${contents}`)),
      `Potential sensitive content in ${file}`,
    );
  }
  console.log(`Scanned ${files.length} packed files`);
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ private: true, type: "module" }));
  npm([
    "install",
    "--no-audit",
    "--no-fund",
    "--ignore-scripts",
    "--no-package-lock",
    `./${archive}`,
    `typescript@${manifest.devDependencies.typescript}`,
    "@types/node@22",
  ]);
  const bin = (name) => join(cwd, "node_modules", ".bin", name);
  assert.match(run(bin(manifest.name), ["--help"]), /snapshot.*watch.*serve.*embed/s);
  writeFileSync(
    join(cwd, "consumer.ts"),
    `
    import {createServer} from "node:http";
    import {fetchBooks,computePressure,createProxyHandler,venues,type Matrix,type Snapshot} from "${manifest.name}";
    const read: (asset:"BTC")=>Promise<Snapshot> = fetchBooks;
    const matrix: Matrix = computePressure({asset:"BTC",timestamp:0,books:[]});
    const pressure: number | null = matrix.pressure;
    createServer(createProxyHandler());
    if (venues.length !== 10 || typeof read !== "function" || pressure !== null) throw Error();
  `,
  );
  run(bin("tsc"), ["--strict", "--target", "es2023", "--module", "nodenext", "consumer.ts"]);
  run(process.execPath, ["consumer.js"]);
  console.log("Isolated install, CLI help, strict TypeScript and ESM runtime passed");
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
