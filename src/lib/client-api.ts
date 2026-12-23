"use client";

import {
  GATE_COOKIE,
  sealRpcEnvelope,
  signEnvelope,
  UPLOAD_TOKEN_HEADER,
} from "@/lib/security/envelope";

const _s = (c: readonly number[]) => String.fromCharCode(...c);
const _G = _s([47, 120, 47, 103]);
const _U = _s([47, 120, 47, 117]);

export const REALTIME_STREAM_URL = _s([47, 120, 47, 115]);

// Tree-shaken primitive numeric opcodes (inlined as bare integers by Terser;
// names are completely stripped from production client bundles).
export const OP_DASHBOARD = 101;
export const OP_AUCTION_BID = 102;
export const OP_CONTACT_SUBMIT = 103;
export const OP_CONTACT_STATUS = 104;
export const OP_REGISTER_PLAYER = 105;
export const OP_REGISTER_PLAYER_STATUS = 106;
export const OP_PRIVACY_CONSENT = 107;
export const OP_AUCTION_VIEWER = 108;
export const OP_NOTIFICATIONS = 109;
export const OP_NOTIFICATION_PREFS = 110;

export const OP_AUTH_LOGIN = 201;
export const OP_AUTH_VERIFY_2FA = 202;
export const OP_AUTH_REGISTER = 203;
export const OP_AUTH_LOGOUT = 204;
export const OP_AUTH_ME = 205;
export const OP_AUTH_2FA_QR = 206;
export const OP_ACCOUNT_DELETE = 207;

export const OP_UPLOAD_PLAYER_PHOTO = 301;
export const OP_UPLOAD_TEAM_LOGO = 302;

export const OP_TEAM_PORTAL = 501;
export const OP_TEAM_ROSTER = 502;
export const OP_TEAM_EXPORT = 503;
export const OP_TEAM_JERSEY = 504;

export const OP_CTRL_MATCHES = 601;
export const OP_CTRL_TOSS = 602;
export const OP_CTRL_BALL = 603;
export const OP_CTRL_LIFECYCLE = 604;

export const OP_AUCTION_CONSOLE = 701;
export const OP_AUCTION_STAGE = 702;
export const OP_AUCTION_CONSOLE_BID = 703;
export const OP_AUCTION_HAMMER = 704;
export const OP_AUCTION_STATUS = 705;

export const OP_ADMIN_OVERVIEW = 801;
export const OP_ADMIN_CONFIG = 802;
export const OP_ADMIN_TEAMS = 803;
export const OP_ADMIN_TEAM = 804;
export const OP_ADMIN_PLAYERS = 805;
export const OP_ADMIN_PLAYER = 806;
export const OP_ADMIN_CONTROLLERS = 807;
export const OP_ADMIN_MATCHES = 808;
export const OP_ADMIN_MATCH = 809;
export const OP_ADMIN_AUCTION = 810;
export const OP_ADMIN_MESSAGE = 811;
export const OP_ADMIN_WHATSAPP = 812;
export const OP_ADMIN_PASSWORD = 813;
export const OP_ADMIN_DATABASE = 814;
export const OP_ADMIN_SESSION = 815;

function readGate(): string {
  if (typeof document === "undefined") return "";
  const prefix = `${GATE_COOKIE}=`;
  const list = document.cookie ? document.cookie.split(";") : [];
  for (const raw of list) {
    const t = raw.trim();
    if (t.startsWith(prefix)) {
      return decodeURIComponent(t.slice(prefix.length));
    }
  }
  return "";
}

function nextNonce(): string {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    return Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
  }
  return (
    Math.random().toString(16).slice(2) +
    Date.now().toString(16) +
    Math.random().toString(16).slice(2)
  ).slice(0, 24);
}

export interface RpcRequestInit {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  id?: string;
  query?: string | Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  headers?: HeadersInit;
  cache?: RequestCache;
  credentials?: RequestCredentials;
}

function buildQuery(
  q?: string | Record<string, string | number | boolean | null | undefined>
): string | undefined {
  if (!q) return undefined;
  if (typeof q === "string") {
    return q.startsWith("?") ? q.slice(1) : q;
  }
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v !== undefined && v !== null && v !== "") {
      params.set(k, String(v));
    }
  }
  const str = params.toString();
  return str || undefined;
}

export async function apiFetch(
  opcode: number,
  init: RpcRequestInit = {}
): Promise<Response> {
  const gate = readGate();
  const ts = Date.now();
  const nonce = nextNonce();

  // Multipart binary upload path (POST /_u with compact signed x-t token)
  if (typeof FormData !== "undefined" && init.body instanceof FormData) {
    const tsStr = String(ts);
    const opStr = String(opcode);
    const sig = signEnvelope(gate, tsStr, nonce, opStr);
    const headers = new Headers(init.headers);
    headers.set(UPLOAD_TOKEN_HEADER, `${tsStr}.${nonce}.${opStr}.${sig}`);

    return fetch(_U, {
      method: "POST",
      credentials: init.credentials ?? "same-origin",
      cache: init.cache ?? "no-store",
      headers,
      body: init.body,
    });
  }

  const method = (init.method || "GET").toUpperCase();
  let parsedBody: unknown = undefined;
  if (init.body !== undefined) {
    if (typeof init.body === "string") {
      try {
        parsedBody = JSON.parse(init.body);
      } catch {
        parsedBody = init.body;
      }
    } else {
      parsedBody = init.body;
    }
  }

  const env = sealRpcEnvelope(gate, nonce, ts, {
    o: opcode,
    m: method,
    i: init.id,
    q: buildQuery(init.query),
    b: parsedBody,
  });

  return fetch(_G, {
    method: "POST",
    credentials: init.credentials ?? "same-origin",
    cache: init.cache ?? "no-store",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(env),
  });
}
