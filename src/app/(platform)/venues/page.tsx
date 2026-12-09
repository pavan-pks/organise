import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { VenuesManager } from "@/components/platform/venues-manager";
import { getDb } from "@/db";
import { events, venues } from "@/db/schema";
import { getSessionUser } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

export default async function VenuesPage() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/");
  }

  const db = getDb();
  const venueRows = await db
    .select({
      id: venues.id,
      name: venues.name,
      address: venues.address,
      capacity: venues.capacity,
      amenities: venues.amenities,
      eventCount: sql<number>`coalesce((
        select count(*)::int
        from ${events} e
        where e.venue_id = ${venues.id} and e.user_id = ${user.userId}
      ), 0)::int`,
    })
    .from(venues)
    .where(eq(venues.userId, user.userId))
    .orderBy(venues.id);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <VenuesManager initialVenues={venueRows} />
    </div>
  );
}
