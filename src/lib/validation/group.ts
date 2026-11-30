import { z } from "zod";
import { GROUP, GROUP_LEVELS } from "@/config/rules";
import { parseTaipeiLocal } from "@/lib/format";

/** 發起揪團表單（FR-7.1）。開始時間是否在未來、最遠 14 天由 service 依 now() 判斷。 */
const players = z.coerce
  .number({ error: "請輸入人數" })
  .int("請輸入整數")
  .min(GROUP.MIN_PLAYERS, `至少 ${GROUP.MIN_PLAYERS} 人（含自己）`)
  .max(GROUP.MAX_PLAYERS, `最多 ${GROUP.MAX_PLAYERS} 人`);

export const createGroupSchema = z
  .object({
    courtCode: z.string().regex(/^[A-Z]\d{2}$/, "請選擇球場"),
    startAt: z.string().transform((v, ctx) => {
      const d = parseTaipeiLocal(v);
      if (!d) ctx.addIssue({ code: "custom", message: "請選擇開始時間" });
      return d ?? new Date(0);
    }),
    durationMin: z.coerce
      .number()
      .refine(
        (n) => (GROUP.DURATION_OPTIONS_MIN as readonly number[]).includes(n),
        "請選擇預計時長",
      ),
    /** 成團人數：到這個人數就算成團 */
    minPlayers: players,
    /** 人數上限：到這個人數就額滿 */
    maxPlayers: players,
    level: z.enum(GROUP_LEVELS, { error: "請選擇程度" }),
    note: z.string().trim().max(GROUP.NOTE_MAX_LENGTH, `備註最多 ${GROUP.NOTE_MAX_LENGTH} 字`),
    wantReserve: z.boolean(),
  })
  .refine((v) => v.maxPlayers >= v.minPlayers, {
    path: ["maxPlayers"],
    message: "人數上限不能少於成團人數",
    // 其他欄位（例如開始時間）有錯時也要檢查，兩個人數欄位本身都沒錯才跑
    when: (payload) =>
      !payload.issues.some((i) => i.path?.[0] === "minPlayers" || i.path?.[0] === "maxPlayers"),
  });

export const noteSchema = z.object({
  note: z.string().trim().max(GROUP.NOTE_MAX_LENGTH, `備註最多 ${GROUP.NOTE_MAX_LENGTH} 字`),
});
