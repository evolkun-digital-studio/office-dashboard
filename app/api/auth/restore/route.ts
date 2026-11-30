import { NextResponse, type NextRequest } from "next/server";
import { adminAuth } from "@/lib/firebase/admin";
import { getSession } from "@/lib/admin/session";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** Recover Firebase client persistence from an existing, fully verified session. */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin !== request.nextUrl.origin) return NextResponse.json({ error: "Not authorised" }, { status: 403, headers });
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Please sign in again." }, { status: 401, headers });
  try {
    const token = await adminAuth().createCustomToken(session.uid, { role: session.role });
    return NextResponse.json({ token }, { headers });
  } catch {
    return NextResponse.json({ error: "Could not restore your sign-in." }, { status: 503, headers });
  }
}
