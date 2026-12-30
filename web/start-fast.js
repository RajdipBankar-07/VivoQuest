const fs = require("fs");
const { execSync, spawn } = require("child_process");

if (!fs.existsSync(".next/BUILD_ID")) {
  console.log("[VivoQuest Web] No production build found — building once for instant navigation...");
  execSync("npx next build", { stdio: "inherit" });
}

const child = spawn("npx", ["next", "start"], { stdio: "inherit", shell: true });
child.on("exit", (code) => process.exit(code ?? 0));
