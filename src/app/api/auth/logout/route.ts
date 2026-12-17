import { NextResponse, type NextRequest } from "next/server";
import { clearAuthCookies } from "@/lib/security/jwt";

export async function POST(request: NextRequest) {
  const response = NextResponse.json({ ok: true });
  clearAuthCookies(response, request.url);
  return response;
}
