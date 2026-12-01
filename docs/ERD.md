# ERD — 球場籃球租借與揪團系統

依 `prisma/schema.prisma`（spec.md §7）繪製。狀態欄位在 SQLite 以字串儲存，可用值寫在註解內。
`AppSetting`（key-value 系統設定）與其他表無關聯，獨立列於最後。

簡報用可縮放檢視：[ERD 檢視器](https://claude.ai/artifact/Y8weVBEF6FuZ7PAuApYCne)（原始檔 `docs/erd-viewer.html`）。

圖檔（可直接貼進報告）：總覽 [PNG](erd-overview.png)／[SVG](erd-overview.svg)、完整欄位 [PNG](erd-full.png)／[SVG](erd-full.svg)。

## 總覽（只列關聯）

```mermaid
erDiagram
    User ||--o{ Session : "登入"
    User ||--o{ EmailVerification : "驗證信箱"
    User ||--o{ Borrow : "借球"
    User ||--o{ Payment : "付款"
    User ||--o{ Coupon : "持有"
    User ||--o{ PointTransaction : "點數異動"
    User ||--o{ CreditEvent : "信用異動(本人)"
    User |o--o{ CreditEvent : "信用異動(操作者)"
    User ||--o{ Notification : "收到"
    User ||--o{ CrowdReport : "回報人潮"
    User ||--o{ Group : "發起"
    User ||--o{ GroupMember : "參加"
    User ||--o{ JoinRequest : "申請加入"
    User ||--o{ Reservation : "建立保留"
    User |o--o{ DamageReport : "回報/被懷疑/判定"
    User |o--o{ BallEvent : "操作"
    User |o--o{ KioskToken : "掃碼使用"

    Court ||--o{ Ball : "置物格放置"
    Court ||--o{ KioskToken : "產生 QR"
    Court ||--o{ Borrow : "借出地點"
    Court ||--o{ Group : "揪團地點"
    Court ||--o{ Reservation : "保留球"
    Court ||--o{ CrowdReport : "被回報"

    Ball ||--o{ Borrow : "被借"
    Ball ||--o{ BallEvent : "狀態紀錄"
    Ball ||--o{ DamageReport : "損壞回報"

    Group ||--o{ GroupMember : "成員"
    Group ||--o{ JoinRequest : "報隊請求"
    Group ||--o{ Reservation : "自動保留"
    Reservation |o--o| Borrow : "取球兌現"

    Borrow |o--o{ Payment : "租金/遺失賠償"
    Borrow |o--o{ DamageReport : "還球回報"
    DamageReport |o--o{ Payment : "損壞賠償"
    Coupon |o--o| Payment : "折抵"
```

## 完整欄位

```mermaid
erDiagram
    User {
        string id PK
        string email UK
        string passwordHash
        string nickname UK "公開只顯示暱稱"
        string role "MEMBER | ADMIN"
        boolean isNccuVerified
        string nccuEmail UK "nullable"
        int creditScore
        int points
        datetime suspendedAt "nullable"
        int lateWithdrawCount
        int reservationNoShowCount
        datetime reserveBannedUntil "nullable"
        int failedLoginCount
        datetime loginLockedUntil "nullable"
        datetime createdAt
    }
    Session {
        string id PK "HMAC(token)"
        string userId FK
        datetime expiresAt
        datetime createdAt
    }
    EmailVerification {
        string id PK
        string userId FK
        string email
        string codeHash
        datetime expiresAt
        int attempts
        datetime consumedAt "nullable"
        datetime createdAt
    }
    Court {
        string id PK
        string code UK "C01..C10"
        string name
        float lat
        float lng
        string address
        string kioskKey UK
        int lockerSlots
    }
    Ball {
        string id PK
        string code UK "B-C01-01"
        string courtId FK "UK(courtId, slotNo)"
        int slotNo
        string status "AVAILABLE | BORROWED | PENDING_INSPECTION | DAMAGED | MAINTENANCE | LOST"
    }
    BallEvent {
        string id PK
        string ballId FK
        string fromStatus "nullable"
        string toStatus
        string reason
        string actorId FK "nullable"
        datetime createdAt
    }
    KioskToken {
        string id PK
        string courtId FK
        string token UK
        string shortCode
        datetime expiresAt
        datetime usedAt "nullable"
        string usedByUserId FK "nullable"
        string resultAction "BORROW | RETURN | CLAIM_RESERVATION"
        int resultSlotNo "nullable"
        datetime createdAt
    }
    Borrow {
        string id PK
        string userId FK
        string ballId FK
        string courtId FK
        string reservationId FK, UK "nullable"
        datetime borrowedAt
        datetime dueAt
        datetime returnedAt "nullable"
        string status "ACTIVE | RETURNED | CANCELLED_PROBLEM | LOST"
        boolean isOverdue
        int overdueNotifyCount
        datetime dueReminderSentAt "nullable"
        int rateApplied
        int fee "nullable"
        string returnCondition "NORMAL | DAMAGED"
        boolean viaReborrow
        datetime lostRecoveredAt "nullable"
    }
    Payment {
        string id PK
        string userId FK
        string borrowId FK "nullable"
        string damageReportId FK "nullable"
        string couponId FK, UK "nullable"
        string type "RENTAL | LOST_COMPENSATION | DAMAGE_COMPENSATION"
        int amount
        int discount
        string method "LINEPAY | EASYCARD"
        string status "PENDING | PAID | FAILED | CANCELLED"
        datetime paidAt "nullable"
        datetime refundedAt "nullable"
        datetime createdAt
    }
    DamageReport {
        string id PK
        string ballId FK
        string borrowId FK "nullable"
        string reporterId FK "nullable"
        string suspectUserId FK "nullable"
        string resolvedById FK "nullable"
        string source "PRE_BORROW | RETURN | ADMIN"
        string problemType "LEAK | BROKEN | OTHER"
        string description
        string status "PENDING | RESOLVED"
        string verdict "NORMAL_WEAR | MINOR | SEVERE | NO_ISSUE"
        datetime resolvedAt "nullable"
        datetime createdAt
    }
    CreditEvent {
        string id PK
        string userId FK
        string actorId FK "nullable"
        int delta
        string reason "ON_TIME | OVERDUE | LOST | DAMAGE_* | ADMIN_ADJUST | AUTO_RESTORE | LOST_RECOVERED"
        string refId "nullable"
        string note
        datetime createdAt
    }
    Group {
        string id PK
        string organizerId FK
        string courtId FK
        datetime startAt
        int durationMin
        int minPlayers
        int maxPlayers
        int extraAdded
        string level "CASUAL | BEGINNER | INTERMEDIATE | ADVANCED"
        string note
        boolean wantReserve
        string status "RECRUITING | FULL | CANCELLED | ENDED"
        datetime autoReserveTriedAt "nullable"
        datetime fullNotifiedAt "nullable"
        datetime rainNotifiedAt "nullable"
        int rainProbability "nullable"
        datetime rainCheckedAt "nullable"
        datetime cancelledAt "nullable"
        datetime endedAt "nullable"
        datetime createdAt
    }
    GroupMember {
        string id PK
        string groupId FK "UK(groupId, userId)"
        string userId FK
        string status "JOINED | WAITLISTED | LEFT"
        datetime joinedAt
        datetime leftAt "nullable"
        boolean isLateWithdraw
    }
    JoinRequest {
        string id PK
        string groupId FK "UK(groupId, userId)"
        string userId FK
        string note
        string status "PENDING | ACCEPTED | DECLINED | EXPIRED"
        datetime createdAt
        datetime decidedAt "nullable"
    }
    Reservation {
        string id PK
        string groupId FK
        string courtId FK
        string createdById FK
        datetime createdAt
        datetime expiresAt
        string status "ACTIVE | FULFILLED | RELEASED | EXPIRED"
        string releaseReason "nullable"
        datetime closedAt "nullable"
    }
    CrowdReport {
        string id PK
        string courtId FK
        string userId FK
        string level "EMPTY | NORMAL | CROWDED | FULL"
        int pointsAwarded
        string eligibilityReason "RECENT_BORROW | NEARBY"
        datetime createdAt
    }
    PointTransaction {
        string id PK
        string userId FK
        int delta
        string type "CROWD_REPORT | ON_TIME_RETURN | NCCU_VERIFIED | REDEEM"
        string note
        string refId "nullable"
        datetime createdAt
    }
    Coupon {
        string id PK
        string userId FK
        string type "DISCOUNT_10 | FREE_30MIN"
        datetime expiresAt
        datetime usedAt "nullable"
        datetime expiryNotifiedAt "nullable"
        datetime createdAt
    }
    Notification {
        string id PK
        string userId FK
        string type
        string title
        string body
        string link "nullable"
        datetime readAt "nullable"
        datetime emailSentAt "nullable"
        datetime createdAt
    }
    AppSetting {
        string key PK
        string value
    }

    User ||--o{ Session : "登入產生"
    User ||--o{ EmailVerification : "申請驗證"
    User ||--o{ Borrow : "借球"
    User ||--o{ Payment : "付款"
    User ||--o{ Coupon : "持有"
    User ||--o{ PointTransaction : "點數異動"
    User ||--o{ CreditEvent : "信用被異動"
    User |o--o{ CreditEvent : "調整信用(管理者)"
    User ||--o{ Notification : "收到"
    User ||--o{ CrowdReport : "回報人潮"
    User ||--o{ Group : "發起"
    User ||--o{ GroupMember : "參加"
    User ||--o{ JoinRequest : "請求加入"
    User ||--o{ Reservation : "建立保留"
    User |o--o{ DamageReport : "回報損壞"
    User |o--o{ DamageReport : "被懷疑損壞"
    User |o--o{ DamageReport : "判定損壞(管理者)"
    User |o--o{ BallEvent : "變更球狀態"
    User |o--o{ KioskToken : "掃碼使用"
    Court ||--o{ Ball : "放置"
    Court ||--o{ KioskToken : "產生 QR"
    Court ||--o{ Borrow : "借出地點"
    Court ||--o{ Group : "揪團地點"
    Court ||--o{ Reservation : "保留球"
    Court ||--o{ CrowdReport : "被回報人潮"
    Ball ||--o{ Borrow : "被借出"
    Ball ||--o{ BallEvent : "記錄狀態"
    Ball ||--o{ DamageReport : "被回報損壞"
    Group ||--o{ GroupMember : "包含成員"
    Group ||--o{ JoinRequest : "收到請求"
    Group ||--o{ Reservation : "保留球"
    Reservation |o--o| Borrow : "取球兌現"
    Borrow |o--o{ Payment : "產生租金/遺失賠償"
    Borrow |o--o{ DamageReport : "還球時回報"
    DamageReport |o--o{ Payment : "產生損壞賠償"
    Coupon |o--o| Payment : "折抵"
```

## 設計說明

- **User ↔ Group 是多對多**，透過 `GroupMember` 關聯（每人每團一筆，退出後再加入沿用同一筆）；場邊報隊另以 `JoinRequest` 記錄（每人每團一次）。
- **Reservation → Borrow 為 0..1 對 0..1**：`Borrow.reservationId` 唯一，保留被取球兌現時才建立對應借用。
- **Borrow → Payment 為 1 對多**（spec §7 列為 1:1）：讓租金與遺失／損壞賠償都能關聯同一次借用。
- **Coupon → Payment 為 0..1 對 0..1**：`Payment.couponId` 唯一，只在付款成功時寫入。
- **User 對 DamageReport 有三種角色**：回報者、被懷疑者（上一位或本次借用者）、判定的管理者。
- `BallEvent`、`CreditEvent`、`PointTransaction` 是稽核／流水紀錄，只新增不修改。
- `refId`（CreditEvent、PointTransaction）是多型參照（可能指向 Borrow、CrowdReport 等），不設外鍵，所以圖上沒有連線。
