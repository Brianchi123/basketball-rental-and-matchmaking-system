-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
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
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "loginLockedUntil" DATETIME,
    "createdAt" DATETIME NOT NULL
);
INSERT INTO "new_User" ("createdAt", "creditScore", "email", "id", "isNccuVerified", "lateWithdrawCount", "nccuEmail", "nickname", "passwordHash", "points", "reservationNoShowCount", "reserveBannedUntil", "role", "suspendedAt") SELECT "createdAt", "creditScore", "email", "id", "isNccuVerified", "lateWithdrawCount", "nccuEmail", "nickname", "passwordHash", "points", "reservationNoShowCount", "reserveBannedUntil", "role", "suspendedAt" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "User_nickname_key" ON "User"("nickname");
CREATE UNIQUE INDEX "User_nccuEmail_key" ON "User"("nccuEmail");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
