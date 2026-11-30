import { loadUpcomingIpos } from "@/news/upcoming-ipos";

export const dynamic = "force-dynamic";

export async function GET() {
  const feed = await loadUpcomingIpos();
  return Response.json(feed, { headers: { "Cache-Control": "no-store" } });
}
