import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getStationWx, isValidIcao } from "@/lib/stationWx";

export const dynamic = "force-dynamic";

// Decoded METAR + TAF for up to 12 ICAO stations (lib/stationWx — shared with
// the daily snapshot). ?xwind=1 attaches the best runway end's crosswind.
export async function GET(request: Request) {
  const session = await auth();
  if (!session?.accessToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = new URL(request.url);
  const ids = Array.from(new Set((url.searchParams.get("ids") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(isValidIcao))).slice(0, 12);
  if (ids.length === 0) return NextResponse.json({ stations: {} });
  const { stations, ok } = await getStationWx(ids, { xwind: url.searchParams.get("xwind") === "1" });
  return NextResponse.json({ stations, ok });
}
