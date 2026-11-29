/** Demo 帳號（純常數，不含任何資料庫操作；登入頁也會引用）。 */

/** Demo 帳號共用密碼（僅供本機測試；README 有同一份表）。 */
export const DEMO_PASSWORD = "demo1234";

export const DEMO_ACCOUNTS = {
  admin: { email: "admin@demo.test", nickname: "管理員", role: "管理者" },
  nccu: { email: "nccu@demo.test", nickname: "政大阿傑", role: "政大會員" },
  general: { email: "general@demo.test", nickname: "路過小明", role: "一般會員" },
  warn: { email: "warn@demo.test", nickname: "常遲還的阿凱", role: "信用警示" },
  suspended: { email: "suspended@demo.test", nickname: "停權中的大雄", role: "停權中" },
  player1: { email: "player1@demo.test", nickname: "三分射手" },
  player2: { email: "player2@demo.test", nickname: "禁區大樹" },
  player3: { email: "player3@demo.test", nickname: "快攻小飛" },
  player4: { email: "player4@demo.test", nickname: "控衛阿哲" },
  player5: { email: "player5@demo.test", nickname: "籃板王" },
  player6: { email: "player6@demo.test", nickname: "週末球友" },
} as const;
export type DemoAccountKey = keyof typeof DEMO_ACCOUNTS;
