// 會員頁面：各頁自行呼叫 requireUser(路徑)，以便登入後回到原頁。
export default function MemberLayout({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto w-full max-w-3xl px-4 pt-6 pb-16">{children}</main>;
}
