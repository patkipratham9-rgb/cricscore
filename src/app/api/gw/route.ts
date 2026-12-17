import { NextResponse, type NextRequest } from "next/server";
import {
  ENVELOPE_WINDOW_MS,
  GATE_COOKIE,
  unsealRpcEnvelope,
  type SealedEnvelope,
} from "@/lib/security/envelope";
import { dispatchSealedRpc } from "@/lib/security/opcode-dispatch.server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const globalForReplay = globalThis as unknown as {
  __csUsedNonces?: Map<string, number>;
};

const usedNonces =
  globalForReplay.__csUsedNonces ??
  (() => {
    const m = new Map<string, number>();
    globalForReplay.__csUsedNonces = m;
    return m;
  })();

function consumeServerNonce(key: string, now: number): boolean {
  if (usedNonces.size > 10000) {
    for (const [k, exp] of usedNonces.entries()) {
      if (exp <= now) usedNonces.delete(k);
    }
  }
  const existing = usedNonces.get(key);
  if (existing && existing > now) return false;
  usedNonces.set(key, now + ENVELOPE_WINDOW_MS + 5_000);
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

  let env: SealedEnvelope;
  try {
    env = (await request.json()) as SealedEnvelope;
  } catch {
    return stealth404();
  }

  if (
    !env ||
    typeof env.n !== "string" ||
    !/^[a-f0-9]{16,32}$/i.test(env.n) ||
    typeof env.t !== "number" ||
    !Number.isFinite(env.t) ||
    typeof env.p !== "string" ||
    env.p.length === 0 ||
    env.p.length > 2_000_000 ||
    typeof env.s !== "string" ||
    env.s.length !== 32
  ) {
    return stealth404();
  }

  const now = Date.now();
  if (Math.abs(now - env.t) > ENVELOPE_WINDOW_MS) {
    return stealth404();
  }

  const inner = unsealRpcEnvelope(gate, env);
  if (!inner) {
    return stealth404();
  }

  if (!consumeServerNonce(`${gate.slice(0, 8)}:${env.n}`, now)) {
    return stealth404();
  }

  const res = await dispatchSealedRpc(request, inner);
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return res;
}
