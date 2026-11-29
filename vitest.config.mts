import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: { "server-only": new URL("./tests/support/empty.ts", import.meta.url).pathname },
  },
  test: {
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/server/services/**", "src/lib/**", "src/config/**"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          // 單元測試不碰資料庫：誤用 Prisma 時直接失敗，而不是悄悄連到某個 DB。
          env: { DATABASE_URL: "" },
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          // 獨立的 SQLite（test.db），不碰開發用的 dev.db。
          env: { DATABASE_URL: "file:./test.db" },
          globalSetup: ["tests/integration/global-setup.ts"],
          // 共用同一個 test.db，檔案依序執行避免互相干擾。
          fileParallelism: false,
        },
      },
    ],
  },
});
