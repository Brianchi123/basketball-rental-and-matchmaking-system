import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript", "prettier"),
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      ".next-e2e/**",
      ".next-tunnel/**",
      "out/**",
      "build/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "src/generated/**",
      ".claude/**",
      "next-env.d.ts",
    ],
  },
  {
    rules: {
      // 以 _ 開頭的參數代表刻意不用（例如 Server Action 的 prevState）
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // CLAUDE.md：業務判斷的「現在時間」只能來自 src/lib/clock.ts 的 now()。
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/clock.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: "請改用 src/lib/clock.ts 的 now()，不可直接 new Date()。",
        },
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: "請改用 src/lib/clock.ts 的 now()，不可直接 Date.now()。",
        },
      ],
    },
  },
];

export default eslintConfig;
