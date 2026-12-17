import { NextResponse, type NextRequest } from "next/server";
import {
  constantTimeEqual,
  ENVELOPE_WINDOW_MS,
  GATE_COOKIE,
  signEnvelope,
  UPLOAD_TOKEN_HEADER,
} from "@/lib/security/envelope";
import { dispatchSealedUpload } from "@/lib/security/opcode-dispatch.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const globalForUploadReplay = globalThis as unknown as {
  __csUsedUploadNonces?: Map<string, number>;
};

const usedUploadNonces =
  globalForUploadReplay.__csUsedUploadNonces ??
  (() => {
    const m = new Map<string, number>();
    globalForUploadReplay.__csUsedUploadNonces = m;
    return m;
  })();

function consumeUploadNonce(key: string, now: number): boolean {
  if (usedUploadNonces.size > 4000) {
    for (const [k, exp] of usedUploadNonces.entries()) {
      if (exp <= now) usedUploadNonces.delete(k);
    }
  }
  const existing = usedUploadNonces.get(key);
  if (existing && existing > now) return false;
  usedUploadNonces.set(key, now + ENVELOPE_WINDOW_MS + 5_000);
  return true;
}

function stealth404() {
  return NextResponse.json(
    { error: "Not Found" },
    {
      status: 404,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      },
    }
  );
}

export async function POST(request: NextRequest) {
  const gate = request.cookies.get(GATE_COOKIE)?.value || "";
  if (gate.length < 16) return stealth404();

  const token = request.headers.get(UPLOAD_TOKEN_HEADER) || "";
  const parts = token.split(".");
  if (parts.length !== 4) return stealth404();

  const [tsStr, nonce, opStr, sig] = parts;
  const ts = Number(tsStr);
  const op = Number(opStr);
  const now = Date.now();

  if (
    !Number.isFinite(ts) ||
    Math.abs(now - ts) > ENVELOPE_WINDOW_MS ||
    !/^[a-f0-9]{16,32}$/i.test(nonce) ||
    !Number.isInteger(op) ||
    sig.length !== 32
  ) {
    return stealth404();
  }

  const expected = signEnvelope(gate, tsStr, nonce, opStr);
  if (!constantTimeEqual(sig, expected)) {
    return stealth404();
  }

  if (!consumeUploadNonce(`${gate.slice(0, 8)}:${nonce}`, now)) {
    return stealth404();
  }

  const res = await dispatchSealedUpload(request, op);
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return res;
}
