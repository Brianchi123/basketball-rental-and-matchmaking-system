-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Borrow" (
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
    "viaReborrow" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "Borrow_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Borrow_ballId_fkey" FOREIGN KEY ("ballId") REFERENCES "Ball" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Borrow_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "Court" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Borrow_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Borrow" ("ballId", "borrowedAt", "courtId", "dueAt", "dueReminderSentAt", "fee", "id", "isOverdue", "overdueNotifyCount", "rateApplied", "reservationId", "returnCondition", "returnedAt", "status", "userId") SELECT "ballId", "borrowedAt", "courtId", "dueAt", "dueReminderSentAt", "fee", "id", "isOverdue", "overdueNotifyCount", "rateApplied", "reservationId", "returnCondition", "returnedAt", "status", "userId" FROM "Borrow";
DROP TABLE "Borrow";
ALTER TABLE "new_Borrow" RENAME TO "Borrow";
CREATE UNIQUE INDEX "Borrow_reservationId_key" ON "Borrow"("reservationId");
CREATE INDEX "Borrow_userId_status_idx" ON "Borrow"("userId", "status");
CREATE INDEX "Borrow_courtId_status_idx" ON "Borrow"("courtId", "status");
CREATE INDEX "Borrow_status_dueAt_idx" ON "Borrow"("status", "dueAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
