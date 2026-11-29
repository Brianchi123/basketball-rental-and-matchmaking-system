import { requireAdmin } from "@/lib/auth";

// Phase 5 實作總覽、球列表、損壞判定、借用紀錄、使用者管理、開發工具（spec.md §5.12）。
export default async function AdminHome() {
  await requireAdmin("/admin");
  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">管理後台</h1>
      <p className="text-muted-foreground mt-2">後台功能會在 Phase 5 加入。</p>
    </div>
  );
}
