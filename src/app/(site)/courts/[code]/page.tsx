import { ChevronLeft, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { getCurrentUser } from "@/lib/auth";
import { now } from "@/lib/clock";
import { ensureClockSynced } from "@/lib/clock-sync";
import { prisma } from "@/lib/prisma";
import { findCourtByCode, getCourtDetail } from "@/server/services/court";
import { CourtDetailView } from "./court-detail-view";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const court = await findCourtByCode(prisma, (await params).code);
  return { title: court ? court.name : "找不到球場" };
}

/** 球場詳情（spec.md §8）：球數、人潮、揪團、回報人潮。 */
export default async function CourtPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const user = await getCurrentUser();
  await ensureClockSynced();
  const court = await getCourtDetail(prisma, code, now());
  if (!court) notFound();

  return (
    <main className="mx-auto w-full max-w-3xl px-4 pt-4 pb-16">
      <Link
        href={`/?court=${court.code}`}
        className={buttonVariants({ variant: "ghost", className: "-ml-3 w-fit" })}
      >
        <ChevronLeft aria-hidden />
        地圖
      </Link>
      <div className="mt-2">
        <p className="text-muted-foreground flex items-center gap-1 text-sm">
          <MapPin className="size-4" aria-hidden />
          {court.address}
        </p>
        <h1 className="mt-0.5 text-2xl font-semibold tracking-tight">{court.name}</h1>
      </div>
      <CourtDetailView initial={court} loggedIn={Boolean(user)} />
    </main>
  );
}
