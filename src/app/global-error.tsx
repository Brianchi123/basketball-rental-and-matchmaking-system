"use client";

/** 連根版面都無法顯示時的最後防線（不依賴樣式與元件）。 */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="zh-Hant-TW">
      <body
        style={{ fontFamily: "system-ui, sans-serif", padding: "48px 16px", textAlign: "center" }}
      >
        <h1 style={{ fontSize: 24 }}>出了點問題</h1>
        <p style={{ color: "#555" }}>系統暫時無法顯示，請稍後再試。</p>
        <button
          type="button"
          onClick={reset}
          style={{ minHeight: 44, padding: "0 20px", fontSize: 16, marginTop: 16 }}
        >
          重試
        </button>
      </body>
    </html>
  );
}
