-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Group" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "organizerId" TEXT NOT NULL,
    "courtId" TEXT NOT NULL,
    "startAt" DATETIME NOT NULL,
    "durationMin" INTEGER NOT NULL,
    "minPlayers" INTEGER NOT NULL,
    "maxPlayers" INTEGER NOT NULL,
    "extraAdded" INTEGER NOT NULL DEFAULT 0,
    "level" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "wantReserve" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL,
    "autoReserveTriedAt" DATETIME,
    "fullNotifiedAt" DATETIME,
    "rainNotifiedAt" DATETIME,
    "cancelledAt" DATETIME,
    "endedAt" DATETIME,
    "createdAt" DATETIME NOT NULL,
    CONSTRAINT "Group_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Group_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "Court" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
-- 既有資料：原「目標人數」同時當作成團人數與人數上限（行為與改版前相同）
INSERT INTO "new_Group" ("autoReserveTriedAt", "cancelledAt", "courtId", "createdAt", "durationMin", "endedAt", "fullNotifiedAt", "id", "level", "note", "organizerId", "rainNotifiedAt", "startAt", "status", "wantReserve", "minPlayers", "maxPlayers") SELECT "autoReserveTriedAt", "cancelledAt", "courtId", "createdAt", "durationMin", "endedAt", "fullNotifiedAt", "id", "level", "note", "organizerId", "rainNotifiedAt", "startAt", "status", "wantReserve", "targetPlayers", "targetPlayers" FROM "Group";
DROP TABLE "Group";
ALTER TABLE "new_Group" RENAME TO "Group";
CREATE INDEX "Group_status_startAt_idx" ON "Group"("status", "startAt");
CREATE INDEX "Group_courtId_startAt_idx" ON "Group"("courtId", "startAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

