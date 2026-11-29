// Phase 0 佔位首頁；Phase 3 換成地圖首頁（spec.md §5.2）。
export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-4 py-12">
      <p className="text-muted-foreground text-sm">政大周邊 10 個籃球場</p>
      <h1 className="text-2xl font-semibold tracking-tight">球場籃球租借與揪團</h1>
      <p className="text-muted-foreground">
        掃描置物櫃螢幕上的 QR Code 借還球，找人揪團，成團後替團隊保留一顆球。
      </p>
      <p className="text-muted-foreground mt-6 text-xs">系統建置中（Phase 0）</p>
    </main>
  );
}
