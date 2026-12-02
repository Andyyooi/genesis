import { searchStocks } from "@/db/queries";

export function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q") ?? "";
  return Response.json(searchStocks(query), { headers: { "Cache-Control": "private, no-store" } });
}
