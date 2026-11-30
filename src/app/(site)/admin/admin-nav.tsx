"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS: Array<{ href: string; label: string; exact?: boolean; dev?: boolean }> = [
  { href: "/admin", label: "總覽", exact: true },
  { href: "/admin/balls", label: "球" },
  { href: "/admin/damage", label: "損壞判定" },
  { href: "/admin/borrows", label: "借用紀錄" },
  { href: "/admin/users", label: "使用者" },
  { href: "/admin/kiosks", label: "置物櫃" },
  { href: "/admin/dev", label: "開發工具", dev: true },
];

/** 後台分頁列：手機上可橫向捲動。 */
export function AdminNav({
  devTools,
  pendingDamage,
}: {
  devTools: boolean;
  pendingDamage: number;
}) {
  const path = usePathname();
  return (
    <nav aria-label="管理後台" className="-mx-4 mb-6 overflow-x-auto border-b px-4">
      <ul className="flex min-w-max gap-1">
        {TABS.filter((t) => !t.dev || devTools).map((t) => {
          const active = t.exact ? path === t.href : path.startsWith(t.href);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className="text-muted-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground flex min-h-11 items-center gap-1.5 border-b-2 border-transparent px-3 text-[15px] font-medium whitespace-nowrap"
              >
                {t.label}
                {t.href === "/admin/damage" && pendingDamage > 0 && (
                  <span className="bg-destructive tabular rounded-full px-1.5 text-xs leading-5 text-white">
                    {pendingDamage}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
