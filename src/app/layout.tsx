import type { Metadata, Viewport } from "next";
import "./globals.css";

// 字型一律用系統字型（見 globals.css 的 --font-sans）：不需連網下載，
// demo 現場網路不穩也能正常顯示；中文本來就是用系統字型。

export const metadata: Metadata = {
  title: {
    default: "球場籃球租借與揪團",
    template: "%s｜球場籃球租借與揪團",
  },
  description: "政大周邊 10 個籃球場：掃碼借還球、找人揪團、替團隊保留球。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // 讓 env(safe-area-inset-*) 生效（底部抽屜避開 iPhone home indicator）
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-Hant-TW">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
