// Start a checkout's server on a free port, with a fixed version number.
const path = require("path");
const net = require("net");
const { spawn } = require("child_process");
const ROOT = path.join(__dirname, "../..");
const freePort = () => new Promise(ok => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }); });
async function startServer(root) {
  const port = await freePort();
  const p = spawn(process.execPath, ["server/server.js"], { cwd: root, env: { ...process.env, PORT: String(port), APP_VERSION: "9.9.9" }, stdio: ["ignore", "pipe", "inherit"] });
  return new Promise((ok, ko) => { p.stdout.once("data", () => ok({ base: `http://127.0.0.1:${port}/identity-paths/`, stop: () => p.kill() })); p.once("exit", c => ko(new Error(`server exited ${c}`))); });
}
module.exports = { ROOT, startServer };
