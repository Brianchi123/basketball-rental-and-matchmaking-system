# Activity Diagrams — 球場籃球租借與揪團系統

依 spec.md §4（業務規則）、§5（功能需求）、§9（排程）繪製。每個動作節點依執行者上色：

| 顏色 | 執行者 |
|---|---|
| 藍 | 使用者（手機） |
| 灰 | 系統（server／service） |
| 橘 | Kiosk 置物櫃螢幕 |
| 綠 | 排程（`runScheduledTasks`） |
| 紅 | 管理者 |

小黑點為開始，大黑點為結束，菱形為判斷。

| # | 流程 | 對應需求 | 圖檔 |
|---|---|---|---|
| 1 | 掃碼與借球 | FR-3、FR-4 | [PNG](activity-1-borrow.png)／[SVG](activity-1-borrow.svg) |
| 2 | 還球與付款 | FR-5、§4.4、§4.5 | [PNG](activity-2-return-pay.png)／[SVG](activity-2-return-pay.svg) |
| 3 | 加入揪團與場邊報隊 | FR-7.5、7.6、7.8、7.10 | [PNG](activity-3-group-join.png)／[SVG](activity-3-group-join.svg) |
| 4 | 退出揪團與遞補 | FR-7.5、7.6、7.7、FR-8.5 | [PNG](activity-4-group-leave.png)／[SVG](activity-4-group-leave.svg) |
| 5 | 保留球 | FR-8 | [PNG](activity-5-reservation.png)／[SVG](activity-5-reservation.svg) |
| 6 | 逾期與遺失 | FR-6 | [PNG](activity-6-overdue-lost.png)／[SVG](activity-6-overdue-lost.svg) |
| 7 | 損壞判定 | FR-12.3、§4.4 | [PNG](activity-7-damage.png)／[SVG](activity-7-damage.svg) |

## 1. 掃碼與借球

```mermaid
flowchart TD
    S(( )):::start --> K1["每 30 秒產生動態 QR<br/>與 6 碼短代碼（有效 60 秒）"]:::kiosk
    K1 --> U1["掃描 QR<br/>或在 /scan 輸入短代碼"]:::user
    U1 --> D1{"token 有效<br/>且未使用？"}
    D1 -- 否 --> X1["顯示「QR Code 已失效，<br/>請重新掃描」"]:::sys --> U1
    D1 -- 是 --> D2{"已登入？"}
    D2 -- 否 --> U2["登入"]:::user --> D1
    D2 -- 是 --> D3{"在此場地有<br/>借用中的球？"}
    D3 -- 是 --> R1["進入還球流程（圖 2）"]:::sys --> E1((( ))):::finish
    D3 -- 否 --> D4{"在其他場地有<br/>借用中的球？"}
    D4 -- 是 --> X2["顯示「請至 Cxx 歸還」"]:::sys --> E2((( ))):::finish
    D4 -- 否 --> D5{"所屬揪團在此場地<br/>有有效保留？"}
    D5 -- 是 --> R2["進入領取保留球流程（圖 5）"]:::sys --> E3((( ))):::finish
    D5 -- 否 --> D6{"無欠款？"}
    D6 -- 否 --> X3["顯示不可借球原因"]:::sys
    D6 -- 是 --> D7{"信用分數 ≥ 60？"}
    D7 -- 否 --> X3
    D7 -- 是 --> D8{"可借球數 ＞ 0？"}
    D8 -- 否 --> X3
    X3 --> E4((( ))):::finish
    D8 -- 是 --> S1["顯示確認頁：費率、上限 3 小時、<br/>預計到期時間、需在本場地歸還"]:::sys
    S1 --> U3["按「確認借球」"]:::user
    U3 --> S2["Transaction：指派 AVAILABLE 球、<br/>建立 Borrow(ACTIVE)、球 → BORROWED、<br/>token 標記已使用"]:::sys
    S2 --> K2["顯示「第 N 格已開啟，請取球」<br/>10 秒後換新 QR"]:::kiosk
    K2 --> U4["取球"]:::user
    U4 --> D9{"借出 5 分鐘內<br/>發現球有問題？"}
    D9 -- 否 --> E5((( ))):::finish
    D9 -- 是 --> U5["回報問題：漏氣／破損／其他＋描述"]:::user
    U5 --> S3["Borrow → CANCELLED_PROBLEM（費用 0）、<br/>球 → PENDING_INSPECTION、<br/>建立 DamageReport(PRE_BORROW)，記錄上一位借用者"]:::sys
    S3 --> D10{"改借另一顆？"}
    D10 -- 是 --> S2
    D10 -- 否 --> E6((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef user fill:#dbeafe,stroke:#2563eb,color:#0b1b3a
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
    classDef kiosk fill:#ffedd5,stroke:#ea580c,color:#3b1a05
    classDef sched fill:#dcfce7,stroke:#16a34a,color:#052e14
    classDef admin fill:#fee2e2,stroke:#dc2626,color:#3b0808
```

## 2. 還球與付款

```mermaid
flowchart TD
    S(( )):::start --> U1["在借出的場地掃 Kiosk<br/>（系統判斷為還球）"]:::user
    U1 --> U2["選擇球況"]:::user
    U2 --> D1{"球況正常？"}
    D1 -- 是 --> S1["球 → AVAILABLE"]:::sys
    D1 -- 否 --> U3["填寫損壞描述（必填）"]:::user
    U3 --> S2["球 → PENDING_INSPECTION、<br/>建立 DamageReport(RETURN)"]:::sys
    S1 --> S3["Borrow 記錄 returnedAt、狀態 → RETURNED"]:::sys
    S2 --> S3
    S3 --> K1["顯示「第 N 格已開啟，請放入球」"]:::kiosk
    K1 --> S4["計算費用：<br/>max(1, ⌈借用分鐘 / 30⌉) × 費率"]:::sys
    S4 --> D2{"逾期？"}
    D2 -- 是 --> S5["扣信用：每 30 分鐘 −5，上限 −30"]:::sys
    D2 -- 否 --> D3{"球況正常？"}
    D3 -- 是 --> S6["信用 +2、點數 +3"]:::sys
    D3 -- 否 --> S7["建立 Payment(PENDING)"]:::sys
    S5 --> S7
    S6 --> S7
    S7 --> D4{"應付金額 = 0？"}
    D4 -- 是 --> E1((( ))):::finish
    D4 -- 否 --> U4["付款頁：選付款方式（LinePay／悠遊卡）、<br/>選優惠券（最多 1 張，可不選）"]:::user
    U4 --> U5["按「模擬付款成功／失敗」"]:::user
    U5 --> D5{"付款成功？"}
    D5 -- 是 --> S8["Payment → PAID、優惠券標記已使用、<br/>通知付款成功"]:::sys --> E2((( ))):::finish
    D5 -- 否 --> S9["Payment → FAILED，列入欠款<br/>（欠款期間不可借球）、通知付款失敗"]:::sys
    S9 --> U6["之後從個人頁重新付款"]:::user --> U4

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef user fill:#dbeafe,stroke:#2563eb,color:#0b1b3a
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
    classDef kiosk fill:#ffedd5,stroke:#ea580c,color:#3b1a05
```

## 3. 加入揪團與場邊報隊

```mermaid
flowchart TD
    S(( )):::start --> U1["在揪團詳情頁按「加入」"]:::user
    U1 --> D1{"尚未開打、未取消或結束？"}
    D1 -- 否 --> X1["顯示不可加入原因"]:::sys
    D1 -- 是 --> D2{"同時段未參加其他團？"}
    D2 -- 否 --> X1
    X1 --> E1((( ))):::finish
    D2 -- 是 --> D3{"成員數 ＜ 人數上限？"}
    D3 -- 是 --> S1["Transaction：成為成員(JOINED)、<br/>通知發起人"]:::sys
    S1 --> D4{"成員數 ≥ 成團人數？"}
    D4 -- 是 --> S2["狀態 → FULL；<br/>第一次成團時通知全體成員"]:::sys --> E2((( ))):::finish
    D4 -- 否 --> E3((( ))):::finish
    D3 -- 否（額滿） --> S3["顯示「這團滿了，不過球場是公共的，<br/>歡迎到場報隊」與最多 3 個<br/>開始時間相差 2 小時內的其他揪團"]:::sys
    S3 --> D5{"要場邊報隊？"}
    D5 -- 否 --> U2["改看其他揪團"]:::user --> E4((( ))):::finish
    D5 -- 是 --> D6{"報隊人數 ＜ 10？"}
    D6 -- 否 --> X1
    D6 -- 是 --> S4["加入場邊報隊(WAITLISTED)<br/>依時間排序"]:::sys
    S4 --> D7{"送出「請求加入」？<br/>（每人每團一次）"}
    D7 -- 否 --> W1["等待遞補（圖 4）"]:::sys --> E5((( ))):::finish
    D7 -- 是 --> U3["填寫附言（≤ 50 字）並送出"]:::user
    U3 --> S5["通知發起人"]:::sys
    S5 --> D8{"開打前發起人回覆？"}
    D8 -- 否 --> S6["開打或揪團取消／結束時<br/>請求自動失效"]:::sys --> W1
    D8 -- 是 --> D9{"發起人選擇"}
    D9 -- 婉拒 --> S7["維持報隊、通知請求者"]:::sys --> W1
    D9 -- 讓他加入 --> D10{"多收額度 ＜ 5<br/>且人數上限 ＜ 20？"}
    D10 -- 否 --> X2["按鈕不可按"]:::sys --> D9
    D10 -- 是 --> S8["人數上限 +1、請求者直接成為成員<br/>（不論報隊順位）、通知請求者"]:::sys --> E6((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef user fill:#dbeafe,stroke:#2563eb,color:#0b1b3a
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
```

## 4. 退出揪團與遞補

```mermaid
flowchart TD
    S(( )):::start --> U1["開打前在揪團詳情頁按「退出」"]:::user
    U1 --> D1{"距開打 ≤ 2 小時？"}
    D1 -- 是 --> S1["臨時退出次數 +1<br/>（不扣信用分）"]:::sys
    D1 -- 否 --> D2{"退出者是發起人？"}
    S1 --> D2
    D2 -- 是 --> D3{"還有其他成員？"}
    D3 -- 否 --> S2["揪團 → CANCELLED、<br/>有效保留釋出、通知全體"]:::sys --> E1((( ))):::finish
    D3 -- 是 --> S3["由最早加入的成員接任發起人"]:::sys
    D2 -- 否 --> S4["Transaction：成員狀態 → LEFT、<br/>通知發起人"]:::sys
    S3 --> S4
    S4 --> D4{"退出者是有效保留的建立者？"}
    D4 -- 是 --> S5["保留 → RELEASED、通知成員"]:::sys
    D4 -- 否 --> D5{"有場邊報隊者且<br/>成員數 ＜ 人數上限？"}
    S5 --> D5
    D5 -- 是 --> S6["第一順位自動遞補為成員、<br/>通知遞補者"]:::sys
    D5 -- 否 --> D6{"成員數 ＜ 成團人數？"}
    S6 --> D6
    D6 -- 否 --> E2((( ))):::finish
    D6 -- 是 --> S7["狀態 → RECRUITING；<br/>尚未領取的保留 → RELEASED"]:::sys --> E3((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef user fill:#dbeafe,stroke:#2563eb,color:#0b1b3a
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
```

## 5. 保留球

```mermaid
flowchart TD
    S(( )):::start --> D0{"觸發方式"}
    D0 -- 自動 --> T1["開打前 15 分鐘：排程檢查<br/>勾選「希望保留球」的揪團"]:::sched
    T1 --> D1{"揪團狀態為 FULL？"}
    D1 -- 否 --> M0["等待手動保留"]:::sys
    D1 -- 是 --> D2{"發起人信用 ≥ 80<br/>且未被禁止保留？"}
    D0 -- 手動 --> U1["保留時間窗內（開打前 15 分～開打），<br/>FULL 揪團的成員按「立即保留」"]:::user
    U1 --> D2b{"按下者信用 ≥ 80<br/>且未被禁止保留？"}
    D2 -- 否 --> F1["通知全體成員失敗原因<br/>與目前剩餘球數"]:::sys
    D2b -- 否 --> F1
    D2 -- 是 --> D3{"該場地可借球數 > 0<br/>且本團尚無保留？"}
    D2b -- 是 --> D3
    D3 -- 否 --> F1
    F1 --> M0
    M0 --> E0((( ))):::finish
    D3 -- 是 --> S1["Transaction：建立 Reservation(ACTIVE)，<br/>有效至開打後 15 分鐘；可借球數 −1"]:::sys
    S1 --> S2["通知全體成員：<br/>「已保留 1 顆球於 Cxx，請在 HH:mm 前領取」"]:::sys
    S2 --> D4{"保留期間發生什麼？"}
    D4 -- 成員到場掃 Kiosk --> U2["走借球檢查<br/>（不受可借球數限制）"]:::user
    U2 --> S3["Reservation → FULFILLED；<br/>領取者成為 Borrow 負責人，以其費率計費"]:::sys
    S3 --> K1["顯示「第 N 格已開啟，請取球」"]:::kiosk --> E1((( ))):::finish
    D4 -- 人數掉到成團人數以下／<br/>建立者退出／揪團取消 --> S4["Reservation → RELEASED、通知成員"]:::sys --> E2((( ))):::finish
    D4 -- 開打後 15 分鐘仍未領取 --> T2["Reservation → EXPIRED、通知成員、<br/>建立者未領取次數 +1"]:::sched
    T2 --> D5{"30 天內累積 3 次？"}
    D5 -- 是 --> S5["14 天內不可保留（不扣信用分）"]:::sys --> E3((( ))):::finish
    D5 -- 否 --> E4((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef user fill:#dbeafe,stroke:#2563eb,color:#0b1b3a
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
    classDef kiosk fill:#ffedd5,stroke:#ea580c,color:#3b1a05
    classDef sched fill:#dcfce7,stroke:#16a34a,color:#052e14
```

## 6. 逾期與遺失（排程）

```mermaid
flowchart TD
    S(( )):::start --> T1["排程執行（每 30 秒；時間快轉後、<br/>管理者按「立即執行排程」時也會執行）"]:::sched
    T1 --> T2["逐筆檢查 ACTIVE 借用"]:::sched
    T2 --> D0{"距到期 ≤ 15 分鐘<br/>且尚未提醒？"}
    D0 -- 是 --> T3["通知借用者即將到期"]:::sched --> E0((( ))):::finish
    D0 -- 否 --> D1{"已超過到期時間？"}
    D1 -- 否 --> E1((( ))):::finish
    D1 -- 是 --> T4["isOverdue = true"]:::sched
    T4 --> D2{"逾期超過 24 小時？"}
    D2 -- 否 --> D3{"通知未滿 3 次，且是逾期當下<br/>或距上次通知 ≥ 30 分鐘？"}
    D3 -- 是 --> T5["通知借用者已逾期"]:::sched --> E2((( ))):::finish
    D3 -- 否 --> E2
    D2 -- 是 --> T6["Transaction：Borrow → LOST、球 → LOST、<br/>信用 −40、建立 NT$500 遺失賠償欠款"]:::sched
    T6 --> T7["通知借用者與管理者"]:::sched
    T7 --> D4{"之後球被尋回？"}
    D4 -- 否 --> E3((( ))):::finish
    D4 -- 是 --> A1["管理者把球標回 AVAILABLE"]:::admin
    A1 --> A2["選擇是否退還賠償、回補分數<br/>（每次借用只處理一次）"]:::admin --> E4((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef sched fill:#dcfce7,stroke:#16a34a,color:#052e14
    classDef admin fill:#fee2e2,stroke:#dc2626,color:#3b0808
```

## 7. 損壞判定

```mermaid
flowchart TD
    S(( )):::start --> D0{"回報來源"}
    D0 -- 借出 5 分鐘內回報 --> S1["DamageReport(PRE_BORROW)<br/>當事人 = 上一位借用者"]:::sys
    D0 -- 還球時回報損壞 --> S2["DamageReport(RETURN)<br/>當事人 = 本次借用者"]:::sys
    D0 -- 管理者建立 --> S3["DamageReport(ADMIN)"]:::admin
    S1 --> S4["球狀態 PENDING_INSPECTION，<br/>列入待處理清單"]:::sys
    S2 --> S4
    S3 --> S4
    S4 --> A1["管理者檢視球、來源、描述、相關借用者"]:::admin
    A1 --> D1{"判定結果"}
    D1 -- NO_ISSUE 查無損壞 --> A2["球 → AVAILABLE"]:::admin
    D1 -- NORMAL_WEAR 正常耗損 --> A3["不扣分；球預設 → MAINTENANCE"]:::admin
    D1 -- MINOR 人為輕微 --> A4["當事人信用 −10；<br/>球預設 → MAINTENANCE"]:::admin
    D1 -- SEVERE 人為嚴重 --> A5["當事人信用 −30、<br/>建立 NT$300 損壞賠償欠款；<br/>球 → DAMAGED"]:::admin
    A2 --> S5["DamageReport → RESOLVED、<br/>寫入 CreditEvent／BallEvent"]:::sys
    A3 --> S5
    A4 --> S5
    A5 --> S5
    S5 --> S6["通知當事人判定結果"]:::sys
    S6 --> D2{"信用跌破 60？"}
    D2 -- 是 --> S7["停權：不可借球<br/>（仍可揪團、回報人潮）"]:::sys --> E1((( ))):::finish
    D2 -- 否 --> E2((( ))):::finish

    classDef start fill:#111,stroke:#111
    classDef finish fill:#111,stroke:#111
    classDef sys fill:#f1f5f9,stroke:#64748b,color:#0f172a
    classDef admin fill:#fee2e2,stroke:#dc2626,color:#3b0808
```
