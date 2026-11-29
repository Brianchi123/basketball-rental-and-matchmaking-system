-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "nickname" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'MEMBER',
    "isNccuVerified" BOOLEAN NOT NULL DEFAULT false,
    "nccuEmail" TEXT,
    "creditScore" INTEGER NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 0,
    "suspendedAt" DATETIME,
    "lateWithdrawCount" INTEGER NOT NULL DEFAULT 0,
    "reservationNoShowCount" INTEGER NOT NULL DEFAULT 0,
    "reserveBannedUntil" DATETIME,
    "createdAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "EmailVerification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumedAt" DATETIME,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "EmailVerification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Court" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lat" REAL NOT NULL,
    "lng" REAL NOT NULL,
    "address" TEXT NOT NULL,
    "kioskKey" TEXT NOT NULL,
    "lockerSlots" INTEGER NOT NULL
);

-- CreateTable
CREATE TABLE "Ball" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "courtId" TEXT NOT NULL,
    "slotNo" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    CONSTRAINT "Ball_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "Court" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BallEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ballId" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "BallEvent_ballId_fkey" FOREIGN KEY ("ballId") REFERENCES "Ball" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BallEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "KioskToken" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "courtId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "shortCode" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "usedAt" DATETIME,
    "usedByUserId" TEXT,
    "resultAction" TEXT,
    "resultSlotNo" INTEGER,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "KioskToken_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "Court" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KioskToken_usedByUserId_fkey" FOREIGN KEY ("usedByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Borrow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "ballId" TEXT NOT NULL,
    "courtId" TEXT NOT NULL,
    "reservationId" TEXT,
    "borrowedAt" DATETIME NOT NULL,
    "dueAt" DATETIME NOT NULL,
    "returnedAt" DATETIME,
    "status" TEXT NOT NULL,
    "isOverdue" BOOLEAN NOT NULL DEFAULT false,
    "overdueNotifyCount" INTEGER NOT NULL DEFAULT 0,
    "dueReminderSentAt" DATETIME,
    "rateApplied" INTEGER NOT NULL,
    "fee" INTEGER,
    "returnCondition" TEXT,
    CONSTRAINT "Borrow_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Borrow_ballId_fkey" FOREIGN KEY ("ballId") REFERENCES "Ball" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Borrow_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "Court" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Borrow_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "borrowId" TEXT,
    "damageReportId" TEXT,
    "type" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "discount" INTEGER NOT NULL DEFAULT 0,
    "couponId" TEXT,
    "method" TEXT,
    "status" TEXT NOT NULL,
    "paidAt" DATETIME,
    "refundedAt" DATETIME,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "Payment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Payment_borrowId_fkey" FOREIGN KEY ("borrowId") REFERENCES "Borrow" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Payment_damageReportId_fkey" FOREIGN KEY ("damageReportId") REFERENCES "DamageReport" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Payment_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "Coupon" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DamageReport" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ballId" TEXT NOT NULL,
    "borrowId" TEXT,
    "reporterId" TEXT,
    "suspectUserId" TEXT,
    "source" TEXT NOT NULL,
    "problemType" TEXT,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "verdict" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "DamageReport_ballId_fkey" FOREIGN KEY ("ballId") REFERENCES "Ball" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DamageReport_borrowId_fkey" FOREIGN KEY ("borrowId") REFERENCES "Borrow" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "DamageReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "DamageReport_suspectUserId_fkey" FOREIGN KEY ("suspectUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "DamageReport_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CreditEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "refId" TEXT,
    "note" TEXT NOT NULL,
    "actorId" TEXT,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "CreditEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CreditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Group" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizerId" TEXT NOT NULL,
    "courtId" TEXT NOT NULL,
    "startAt" DATETIME NOT NULL,
    "durationMin" INTEGER NOT NULL,
    "targetPlayers" INTEGER NOT NULL,
    "level" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "wantReserve" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL,
    "autoReserveTriedAt" DATETIME,
    "rainNotifiedAt" DATETIME,
    "cancelledAt" DATETIME,
    "endedAt" DATETIME,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "Group_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Group_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "Court" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "GroupMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "joinedAt" DATETIME NOT NULL,
    "leftAt" DATETIME,
    "isLateWithdraw" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "GroupMember_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GroupMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "courtId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "status" TEXT NOT NULL,
    "releaseReason" TEXT,
    "closedAt" DATETIME,
    CONSTRAINT "Reservation_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Reservation_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "Court" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Reservation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CrowdReport" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "courtId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "pointsAwarded" INTEGER NOT NULL DEFAULT 0,
    "eligibilityReason" TEXT,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "CrowdReport_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "Court" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CrowdReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PointTransaction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "refId" TEXT,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "PointTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Coupon" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "usedAt" DATETIME,
    "expiryNotifiedAt" DATETIME,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "Coupon_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link" TEXT,
    "readAt" DATETIME,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_nickname_key" ON "User"("nickname");

-- CreateIndex
CREATE UNIQUE INDEX "User_nccuEmail_key" ON "User"("nccuEmail");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "EmailVerification_userId_idx" ON "EmailVerification"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Court_code_key" ON "Court"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Court_kioskKey_key" ON "Court"("kioskKey");

-- CreateIndex
CREATE UNIQUE INDEX "Ball_code_key" ON "Ball"("code");

-- CreateIndex
CREATE INDEX "Ball_courtId_status_idx" ON "Ball"("courtId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Ball_courtId_slotNo_key" ON "Ball"("courtId", "slotNo");

-- CreateIndex
CREATE INDEX "BallEvent_ballId_idx" ON "BallEvent"("ballId");

-- CreateIndex
CREATE UNIQUE INDEX "KioskToken_token_key" ON "KioskToken"("token");

-- CreateIndex
CREATE INDEX "KioskToken_courtId_expiresAt_idx" ON "KioskToken"("courtId", "expiresAt");

-- CreateIndex
CREATE INDEX "KioskToken_shortCode_idx" ON "KioskToken"("shortCode");

-- CreateIndex
CREATE UNIQUE INDEX "Borrow_reservationId_key" ON "Borrow"("reservationId");

-- CreateIndex
CREATE INDEX "Borrow_userId_status_idx" ON "Borrow"("userId", "status");

-- CreateIndex
CREATE INDEX "Borrow_courtId_status_idx" ON "Borrow"("courtId", "status");

-- CreateIndex
CREATE INDEX "Borrow_status_dueAt_idx" ON "Borrow"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_couponId_key" ON "Payment"("couponId");

-- CreateIndex
CREATE INDEX "Payment_userId_status_idx" ON "Payment"("userId", "status");

-- CreateIndex
CREATE INDEX "DamageReport_status_idx" ON "DamageReport"("status");

-- CreateIndex
CREATE INDEX "CreditEvent_userId_createdAt_idx" ON "CreditEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Group_status_startAt_idx" ON "Group"("status", "startAt");

-- CreateIndex
CREATE INDEX "Group_courtId_startAt_idx" ON "Group"("courtId", "startAt");

-- CreateIndex
CREATE INDEX "GroupMember_userId_status_idx" ON "GroupMember"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "GroupMember_groupId_userId_key" ON "GroupMember"("groupId", "userId");

-- CreateIndex
CREATE INDEX "Reservation_courtId_status_idx" ON "Reservation"("courtId", "status");

-- CreateIndex
CREATE INDEX "Reservation_groupId_status_idx" ON "Reservation"("groupId", "status");

-- CreateIndex
CREATE INDEX "CrowdReport_courtId_createdAt_idx" ON "CrowdReport"("courtId", "createdAt");

-- CreateIndex
CREATE INDEX "CrowdReport_userId_createdAt_idx" ON "CrowdReport"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PointTransaction_userId_createdAt_idx" ON "PointTransaction"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Coupon_userId_usedAt_idx" ON "Coupon"("userId", "usedAt");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");
