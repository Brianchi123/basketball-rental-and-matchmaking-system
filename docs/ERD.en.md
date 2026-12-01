# ERD — Court Basketball Rental & Group Play System

Drawn from `prisma/schema.prisma` (spec.md §7). Status columns are stored as strings in SQLite; allowed values are listed in the comments.
`AppSetting` (key-value system settings) has no relationships and is listed on its own.

Zoomable viewer for presenting: `docs/erd-viewer.html`.
Images: overview [PNG](erd-en-overview.png) / [SVG](erd-en-overview.svg), full [PNG](erd-en-full.png) / [SVG](erd-en-full.svg).

## Overview (relationships only)

```mermaid
erDiagram
    User ||--o{ Session : "has"
    User ||--o{ EmailVerification : "requests"
    User ||--o{ Borrow : "borrows"
    User ||--o{ Payment : "pays"
    User ||--o{ Coupon : "owns"
    User ||--o{ PointTransaction : "earns or spends"
    User ||--o{ CreditEvent : "receives"
    User |o--o{ CreditEvent : "adjusts (admin)"
    User ||--o{ Notification : "receives"
    User ||--o{ CrowdReport : "submits"
    User ||--o{ Group : "organizes"
    User ||--o{ GroupMember : "joins as"
    User ||--o{ JoinRequest : "sends"
    User ||--o{ Reservation : "creates"
    User |o--o{ DamageReport : "reports"
    User |o--o{ DamageReport : "is suspected in"
    User |o--o{ DamageReport : "resolves (admin)"
    User |o--o{ BallEvent : "triggers"
    User |o--o{ KioskToken : "scans"
    Court ||--o{ Ball : "stores"
    Court ||--o{ KioskToken : "issues"
    Court ||--o{ Borrow : "is pickup site of"
    Court ||--o{ Group : "hosts"
    Court ||--o{ Reservation : "holds ball for"
    Court ||--o{ CrowdReport : "receives"
    Ball ||--o{ Borrow : "is lent in"
    Ball ||--o{ BallEvent : "logs"
    Ball ||--o{ DamageReport : "is subject of"
    Group ||--o{ GroupMember : "has"
    Group ||--o{ JoinRequest : "receives"
    Group ||--o{ Reservation : "reserves via"
    Reservation |o--o| Borrow : "fulfilled by"
    Borrow |o--o{ Payment : "bills"
    Borrow |o--o{ DamageReport : "reported on return"
    DamageReport |o--o{ Payment : "bills compensation"
    Coupon |o--o| Payment : "discounts"
```

## Full attributes

```mermaid
erDiagram
    User {
        string id PK
        string email UK
        string passwordHash
        string nickname UK "public pages show nickname only"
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

    User ||--o{ Session : "has"
    User ||--o{ EmailVerification : "requests"
    User ||--o{ Borrow : "borrows"
    User ||--o{ Payment : "pays"
    User ||--o{ Coupon : "owns"
    User ||--o{ PointTransaction : "earns or spends"
    User ||--o{ CreditEvent : "receives"
    User |o--o{ CreditEvent : "adjusts (admin)"
    User ||--o{ Notification : "receives"
    User ||--o{ CrowdReport : "submits"
    User ||--o{ Group : "organizes"
    User ||--o{ GroupMember : "joins as"
    User ||--o{ JoinRequest : "sends"
    User ||--o{ Reservation : "creates"
    User |o--o{ DamageReport : "reports"
    User |o--o{ DamageReport : "is suspected in"
    User |o--o{ DamageReport : "resolves (admin)"
    User |o--o{ BallEvent : "triggers"
    User |o--o{ KioskToken : "scans"
    Court ||--o{ Ball : "stores"
    Court ||--o{ KioskToken : "issues"
    Court ||--o{ Borrow : "is pickup site of"
    Court ||--o{ Group : "hosts"
    Court ||--o{ Reservation : "holds ball for"
    Court ||--o{ CrowdReport : "receives"
    Ball ||--o{ Borrow : "is lent in"
    Ball ||--o{ BallEvent : "logs"
    Ball ||--o{ DamageReport : "is subject of"
    Group ||--o{ GroupMember : "has"
    Group ||--o{ JoinRequest : "receives"
    Group ||--o{ Reservation : "reserves via"
    Reservation |o--o| Borrow : "fulfilled by"
    Borrow |o--o{ Payment : "bills"
    Borrow |o--o{ DamageReport : "reported on return"
    DamageReport |o--o{ Payment : "bills compensation"
    Coupon |o--o| Payment : "discounts"
```

## Design notes

- **User and Group are many-to-many** through `GroupMember` (one row per user per group; rejoining reuses the row). Waitlisted users' requests to join are stored in `JoinRequest` (one per user per group).
- **Reservation to Borrow is 0..1 to 0..1**: `Borrow.reservationId` is unique and is set only when a reserved ball is picked up.
- **Borrow to Payment is one-to-many** (spec §7 lists 1:1) so rent and lost/damage compensation can all point to the same borrow.
- **Coupon to Payment is 0..1 to 0..1**: `Payment.couponId` is unique and is written only when the payment succeeds.
- **User plays three roles in DamageReport**: reporter, suspect (previous or current borrower), and the admin who resolves it.
- `BallEvent`, `CreditEvent` and `PointTransaction` are append-only audit logs.
- `refId` (CreditEvent, PointTransaction) is a polymorphic reference (Borrow, CrowdReport, ...) with no foreign key, so it has no line in the diagram.
