/**
 * 公開頁面與 API 能看到的使用者欄位（spec.md §2 隱私、§6）：只有暱稱與政大標記。
 * 任何公開查詢都必須用這個 select，不可 include 整個 user。
 */
export const publicUserSelect = {
  id: true,
  nickname: true,
  isNccuVerified: true,
} as const;

export interface PublicUser {
  id: string;
  nickname: string;
  isNccuVerified: boolean;
}
