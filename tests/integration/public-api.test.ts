import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/groups/route";
import { now } from "@/lib/clock";
import { DEMO_ACCOUNTS, seedDemoData } from "@/server/seed";
import { clearDatabase, createTestPrisma } from "./helpers";

const prisma = createTestPrisma();

describe("公開揪團 API（T-A2）", () => {
  beforeAll(async () => {
    await clearDatabase(prisma);
    await seedDemoData(prisma, now());
  });
  afterAll(() => prisma.$disconnect());

  it("回應包含暱稱與政大標記，但不含任何 email", async () => {
    const res = await GET(new Request("http://localhost/api/groups"));
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text) as {
      groups: Array<{
        organizer: { nickname: string; isNccuVerified: boolean };
        members: unknown[];
      }>;
    };

    expect(body.groups.length).toBeGreaterThan(0);
    expect(body.groups[0].organizer).toHaveProperty("nickname");
    expect(body.groups[0].organizer).toHaveProperty("isNccuVerified");

    // 不論欄位名稱或內容，都不能出現 email
    expect(text).not.toMatch(/"email"/i);
    expect(text).not.toMatch(/nccuEmail/i);
    expect(text).not.toMatch(/passwordHash/i);
    for (const acc of Object.values(DEMO_ACCOUNTS)) expect(text).not.toContain(acc.email);
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
  });
});
