import { describe, expect, it } from "vitest";
import { createGroupSchema } from "@/lib/validation/group";

const base = {
  courtCode: "C01",
  startAt: "2026-12-01T18:00",
  durationMin: "60",
  minPlayers: "4",
  maxPlayers: "6",
  level: "CASUAL",
  note: "",
  wantReserve: false,
};
const paths = (input: object) => {
  const r = createGroupSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("發起揪團表單：成團人數／人數上限（FR-7.1）", () => {
  it("成團 4／上限 6 通過；上限可等於成團人數", () => {
    expect(paths(base)).toEqual([]);
    expect(paths({ ...base, maxPlayers: "4" })).toEqual([]);
  });

  it("上限 < 成團人數 → 錯誤在 maxPlayers", () => {
    expect(paths({ ...base, minPlayers: "6", maxPlayers: "4" })).toEqual(["maxPlayers"]);
  });

  it("其他欄位同時有錯時，人數顛倒的錯誤也一起回報（不用多送一次才看到）", () => {
    expect(paths({ ...base, startAt: "", minPlayers: "6", maxPlayers: "4" }).sort()).toEqual(
      ["maxPlayers", "startAt"].sort(),
    );
  });

  it("人數欄位本身無效時不再額外檢查大小", () => {
    expect(paths({ ...base, minPlayers: "1", maxPlayers: "4" })).toEqual(["minPlayers"]);
  });
});
