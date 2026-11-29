import { SiteHeader } from "@/components/site-header";

/** 一般頁面（含頂部列）。Kiosk 模擬畫面不在此群組內，全螢幕顯示。 */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      {children}
    </>
  );
}
