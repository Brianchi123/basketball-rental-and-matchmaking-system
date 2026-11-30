// npm run dev:tunnel — 用 cloudflared 臨時通道把 dev server 公開到網際網路（demo 用）。
//
// 1. 啟動 cloudflared quick tunnel（免帳號），取得 https://<隨機>.trycloudflare.com
// 2. 以 BASE_URL=<通道網址> 啟動 next dev，Kiosk QR 與 email 連結都會指向通道網址
// 3. Ctrl+C 同時關閉兩者（通道網址每次啟動都不同）
//
// 注意：通道網址是公開的，拿到網址的人都能用 demo 帳號登入；demo 結束請立即關閉。
import { spawn } from "node:child_process";
import net from "node:net";

const PORT = Number(process.env.PORT || 3000);
const TUNNEL_URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;

function portInUse(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(true));
    srv.once("listening", () => srv.close(() => resolve(false)));
    srv.listen(port);
  });
}

if (await portInUse(PORT)) {
  console.error(
    `\n✖ port ${PORT} 已被使用（可能已有 npm run dev 在跑）。請先關掉它，或改用 PORT=3001 npm run dev:tunnel。\n`,
  );
  process.exit(1);
}

const children = [];
let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const c of children) if (c.exitCode === null) c.kill("SIGTERM");
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

console.log("▶ 啟動 cloudflared 臨時通道…");
const tunnel = spawn(
  "cloudflared",
  ["tunnel", "--no-autoupdate", "--url", `http://localhost:${PORT}`],
  { stdio: ["ignore", "pipe", "pipe"] },
);
children.push(tunnel);

tunnel.on("error", (e) => {
  if (e.code === "ENOENT") {
    console.error("\n✖ 找不到 cloudflared。macOS 請先執行：brew install cloudflared\n");
  } else {
    console.error(e);
  }
  shutdown(1);
});
tunnel.on("exit", (code) => {
  if (!shuttingDown) {
    console.error(`\n✖ cloudflared 已結束（exit ${code}），通道關閉。`);
    shutdown(1);
  }
});

const timeout = setTimeout(() => {
  console.error("\n✖ 30 秒內沒有取得通道網址，請確認網路連線後重試。");
  shutdown(1);
}, 30_000);

let started = false;
function onTunnelOutput(chunk) {
  const text = chunk.toString();
  if (process.env.DEBUG_TUNNEL) process.stderr.write(text);
  const m = text.match(TUNNEL_URL_RE);
  if (!m || started) return;
  started = true;
  clearTimeout(timeout);
  startNext(m[0]);
}
tunnel.stdout.on("data", onTunnelOutput);
tunnel.stderr.on("data", onTunnelOutput);

function startNext(publicUrl) {
  const next = spawn("npx", ["next", "dev", "--turbopack", "-p", String(PORT)], {
    stdio: "inherit",
    // 獨立的建置資料夾：可與 npm run dev 同時執行，不會互相覆蓋 .next
    env: {
      ...process.env,
      BASE_URL: publicUrl,
      PORT: String(PORT),
      NEXT_DIST_DIR: process.env.NEXT_DIST_DIR || ".next-tunnel",
    },
  });
  children.push(next);
  next.on("exit", (code) => {
    if (!shuttingDown) shutdown(code ?? 0);
  });

  const line = "─".repeat(64);
  console.log(`\n${line}`);
  console.log("  公開網址（任何網路的裝置都能開）：");
  console.log(`    ${publicUrl}`);
  console.log(`  置物櫃網址列表：${publicUrl}/admin/kiosks（以 admin@demo.test 登入）`);
  console.log(`  手機輸入代碼：  ${publicUrl}/scan`);
  console.log("  ⚠ 網址公開，任何人都能用 demo 帳號登入；demo 結束請按 Ctrl+C 關閉。");
  console.log("  ⚠ 通道剛建立時可能要等 10–30 秒才連得上。");
  console.log(`${line}\n`);
}
