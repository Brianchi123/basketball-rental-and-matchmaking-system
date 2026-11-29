import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // E2E 用獨立的建置資料夾，可與 npm run dev 同時執行
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // 開發模式左下角的 Next.js 標誌會蓋住手機版列表最後一列（demo 也用 dev server）
  devIndicators: false,
  // 家目錄有其他 lockfile 時，固定以本專案為 workspace root。
  turbopack: { root: path.resolve(__dirname) },
  outputFileTracingRoot: path.resolve(__dirname),
};

export default nextConfig;
