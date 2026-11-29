import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 家目錄有其他 lockfile 時，固定以本專案為 workspace root。
  turbopack: { root: path.resolve(__dirname) },
  outputFileTracingRoot: path.resolve(__dirname),
};

export default nextConfig;
