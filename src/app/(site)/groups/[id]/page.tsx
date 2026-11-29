import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { formatDateTime } from "@/lib/format";
import { prisma } from "@/lib/prisma";
import { getGroupDetail } from "@/server/services/group";
import { GroupDetailView } from "./group-detail-view";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  await ensureClockSynced();
  const g = await getGroupDetail(prisma, (await params).id, null, now());
  return { title: g ? `${g.court.name} ${formatDateTime(g.startAt)} 揪團` : "找不到揪團" };
}

/** 揪團詳情（FR-7.3）：公開可看，操作需登入。 */
export default async function GroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const user = await getCurrentUser();
  await ensureClockSynced();
  const group = await getGroupDetail(prisma, id, user?.id ?? null, now());
  if (!group) notFound();
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pt-4 pb-16">
      <GroupDetailView
        initial={JSON.parse(JSON.stringify(group))}
        loggedIn={Boolean(user)}
        justCreated={sp.created === "1"}
      />
    </main>
  );
}
