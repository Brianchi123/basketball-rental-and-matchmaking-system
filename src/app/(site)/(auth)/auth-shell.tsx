/** 登入／註冊頁共用版面：手機單欄、內容靠上，鍵盤彈出時不被遮住。 */
export function AuthShell({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-sm px-4 pt-8 pb-16">
      <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      <p className="text-muted-foreground mt-1.5 text-[15px]">{lead}</p>
      <div className="mt-7">{children}</div>
    </main>
  );
}
