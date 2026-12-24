const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const index = path.join(root, "public", "index.html");

function hasCargo() {
  const probe = spawnSync("cargo", ["--version"], { stdio: "ignore" });
  return probe.status === 0;
}

if (hasCargo()) {
  const built = spawnSync("cargo", ["run", "--quiet", "--", "--export", "public"], {
    cwd: root,
    stdio: "inherit",
  });
  if (built.status !== 0) process.exit(built.status || 1);
} else if (!fs.existsSync(index)) {
  console.error("public/index.html is missing and cargo is not available to export it.");
  process.exit(1);
}

if (!fs.existsSync(index)) {
  console.error("static export did not produce public/index.html");
  process.exit(1);
}
