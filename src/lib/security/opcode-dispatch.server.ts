import { NextRequest, NextResponse } from "next/server";

import * as rDashboard from "@/app/api/dashboard/route";
import * as rAuctionBid from "@/app/api/auction/bid/route";
import * as rContact from "@/app/api/contact/route";
import * as rContactStatus from "@/app/api/contact/status/route";
import * as rRegPlayer from "@/app/api/register-player/route";
import * as rRegPlayerStatus from "@/app/api/register-player/status/route";
import * as rPrivacyConsent from "@/app/api/privacy/consent/route";
import * as rAuctionViewer from "@/app/api/auction/viewer/route";
import * as rNotifications from "@/app/api/notifications/route";
import * as rNotificationPrefs from "@/app/api/notifications/preferences/route";

import * as rAuthLogin from "@/app/api/auth/login/route";
import * as rAuth2fa from "@/app/api/auth/verify-2fa/route";
import * as rAuthRegister from "@/app/api/auth/register/route";
import * as rAuthLogout from "@/app/api/auth/logout/route";
import * as rAuthMe from "@/app/api/auth/me/route";
import * as rAuth2faQr from "@/app/api/auth/2fa-qr/route";
import * as rAccountDelete from "@/app/api/account/delete/route";

import * as rUploadPlayerPhoto from "@/app/api/uploads/player-photo/route";
import * as rUploadTeamLogo from "@/app/api/uploads/team-logo/route";

import * as rTeamPortal from "@/app/api/team/portal/route";
import * as rTeamRoster from "@/app/api/team/roster/route";
import * as rTeamExport from "@/app/api/team/export/route";
import * as rTeamJersey from "@/app/api/team/jersey/route";

import * as rCtrlMatches from "@/app/api/controller/matches/route";
import * as rCtrlToss from "@/app/api/controller/matches/[id]/toss/route";
import * as rCtrlBall from "@/app/api/controller/matches/[id]/ball/route";
import * as rCtrlLifecycle from "@/app/api/controller/matches/[id]/lifecycle/route";

import * as rAuctionConsole from "@/app/api/auction/console/route";
import * as rAuctionStage from "@/app/api/auction/console/stage/route";
import * as rAuctionConsoleBid from "@/app/api/auction/console/bid/route";
import * as rAuctionHammer from "@/app/api/auction/console/hammer/route";
import * as rAuctionStatus from "@/app/api/auction/console/status/route";

import * as rAdminOverview from "@/app/api/admin/overview/route";
import * as rAdminConfig from "@/app/api/admin/config/route";
import * as rAdminTeams from "@/app/api/admin/teams/route";
import * as rAdminTeamId from "@/app/api/admin/teams/[id]/route";
import * as rAdminPlayers from "@/app/api/admin/players/route";
import * as rAdminPlayerId from "@/app/api/admin/players/[id]/route";
import * as rAdminControllers from "@/app/api/admin/controllers/route";
import * as rAdminMatches from "@/app/api/admin/matches/route";
import * as rAdminMatchId from "@/app/api/admin/matches/[id]/route";
import * as rAdminAuction from "@/app/api/admin/auction/route";
import * as rAdminMessageId from "@/app/api/admin/messages/[id]/route";
import * as rAdminWhatsapp from "@/app/api/admin/whatsapp/route";
import * as rAdminPassword from "@/app/api/admin/password/route";
import * as rAdminDatabase from "@/app/api/admin/database/route";
import * as rAdminSession from "@/app/api/admin/session/route";

type StaticHandler = (req: NextRequest) => Promise<Response> | Response;
type DynamicHandler = (
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) => Promise<Response> | Response;

interface StaticEntry {
  kind: "static";
  handlers: Partial<Record<"GET" | "POST" | "PATCH" | "DELETE", StaticHandler>>;
}

interface DynamicEntry {
  kind: "dynamic";
  handlers: Partial<Record<"GET" | "POST" | "PATCH" | "DELETE", DynamicHandler>>;
}

const RPC_TABLE: Record<number, StaticEntry | DynamicEntry> = {
  // Public
  101: { kind: "static", handlers: { GET: () => rDashboard.GET() } },
  102: { kind: "static", handlers: { POST: rAuctionBid.POST } },
  103: { kind: "static", handlers: { POST: rContact.POST } },
  104: { kind: "static", handlers: { POST: rContactStatus.POST } },
  105: { kind: "static", handlers: { POST: rRegPlayer.POST } },
  106: { kind: "static", handlers: { POST: rRegPlayerStatus.POST } },
  107: {
    kind: "static",
    handlers: { GET: () => rPrivacyConsent.GET(), POST: rPrivacyConsent.POST },
  },
  108: {
    kind: "static",
    handlers: { GET: () => rAuctionViewer.GET() },
  },
  109: {
    kind: "static",
    handlers: { GET: rNotifications.GET, PATCH: rNotifications.PATCH },
  },
  110: {
    kind: "static",
    handlers: {
      GET: () => rNotificationPrefs.GET(),
      PATCH: rNotificationPrefs.PATCH,
    },
  },

  // Auth & Account
  201: { kind: "static", handlers: { POST: rAuthLogin.POST } },
  202: { kind: "static", handlers: { POST: rAuth2fa.POST } },
  203: { kind: "static", handlers: { POST: rAuthRegister.POST } },
  204: { kind: "static", handlers: { POST: rAuthLogout.POST } },
  205: { kind: "static", handlers: { GET: () => rAuthMe.GET() } },
  206: { kind: "static", handlers: { GET: () => rAuth2faQr.GET() } },
  207: { kind: "static", handlers: { POST: rAccountDelete.POST } },

  // Team Portal
  501: {
    kind: "static",
    handlers: { GET: rTeamPortal.GET, PATCH: rTeamPortal.PATCH },
  },
  502: {
    kind: "static",
    handlers: { POST: () => rTeamRoster.POST(), PATCH: rTeamRoster.PATCH },
  },
  503: { kind: "static", handlers: { GET: rTeamExport.GET } },
  504: { kind: "static", handlers: { POST: rTeamJersey.POST } },

  // Match Controller
  601: { kind: "static", handlers: { GET: () => rCtrlMatches.GET() } },
  602: { kind: "dynamic", handlers: { POST: rCtrlToss.POST } },
  603: {
    kind: "dynamic",
    handlers: { POST: rCtrlBall.POST, DELETE: rCtrlBall.DELETE },
  },
  604: { kind: "dynamic", handlers: { POST: rCtrlLifecycle.POST } },

  // Auction Console
  701: { kind: "static", handlers: { GET: rAuctionConsole.GET } },
  702: { kind: "static", handlers: { POST: rAuctionStage.POST } },
  703: {
    kind: "static",
    handlers: { POST: rAuctionConsoleBid.POST, DELETE: rAuctionConsoleBid.DELETE },
  },
  704: { kind: "static", handlers: { POST: rAuctionHammer.POST } },
  705: { kind: "static", handlers: { POST: rAuctionStatus.POST } },

  // Admin Panel
  801: { kind: "static", handlers: { GET: () => rAdminOverview.GET() } },
  802: { kind: "static", handlers: { PATCH: rAdminConfig.PATCH } },
  803: {
    kind: "static",
    handlers: { GET: () => rAdminTeams.GET(), POST: rAdminTeams.POST },
  },
  804: {
    kind: "dynamic",
    handlers: { PATCH: rAdminTeamId.PATCH, DELETE: rAdminTeamId.DELETE },
  },
  805: {
    kind: "static",
    handlers: { GET: () => rAdminPlayers.GET(), POST: rAdminPlayers.POST },
  },
  806: {
    kind: "dynamic",
    handlers: { PATCH: rAdminPlayerId.PATCH, DELETE: rAdminPlayerId.DELETE },
  },
  807: {
    kind: "static",
    handlers: {
      GET: () => rAdminControllers.GET(),
      POST: rAdminControllers.POST,
      DELETE: rAdminControllers.DELETE,
    },
  },
  808: {
    kind: "static",
    handlers: { GET: () => rAdminMatches.GET(), POST: rAdminMatches.POST },
  },
  809: {
    kind: "dynamic",
    handlers: { PATCH: rAdminMatchId.PATCH, DELETE: rAdminMatchId.DELETE },
  },
  810: { kind: "static", handlers: { POST: rAdminAuction.POST } },
  811: {
    kind: "dynamic",
    handlers: { PATCH: rAdminMessageId.PATCH, DELETE: rAdminMessageId.DELETE },
  },
  812: {
    kind: "static",
    handlers: {
      GET: () => rAdminWhatsapp.GET(),
      PATCH: rAdminWhatsapp.PATCH,
      POST: rAdminWhatsapp.POST,
    },
  },
  813: { kind: "static", handlers: { POST: rAdminPassword.POST } },
  814: { kind: "static", handlers: { GET: rAdminDatabase.GET } },
  815: { kind: "static", handlers: { GET: () => rAdminSession.GET() } },
};

const UPLOAD_TABLE: Record<number, StaticHandler> = {
  301: rUploadPlayerPhoto.POST,
  302: rUploadTeamLogo.POST,
};

function buildSyntheticRequest(
  original: NextRequest,
  method: string,
  queryString?: string,
  body?: unknown
): NextRequest {
  const qs = queryString
    ? queryString.startsWith("?")
      ? queryString
      : `?${queryString}`
    : "";
  const synthUrl = new URL(`/_internal${qs}`, original.url);

  const headers = new Headers();
  const forwardHeaders = [
    "cookie",
    "user-agent",
    "x-forwarded-for",
    "x-forwarded-proto",
    "x-forwarded-host",
    "cf-connecting-ip",
    "x-real-ip",
    "host",
    "origin",
    "referer",
    "accept",
    "accept-language",
  ];
  for (const name of forwardHeaders) {
    const val = original.headers.get(name);
    if (val) headers.set(name, val);
  }

  const upper = method.toUpperCase();
  const hasBody = body !== undefined && upper !== "GET" && upper !== "HEAD";
  if (hasBody) {
    headers.set("content-type", "application/json");
  }

  return new NextRequest(synthUrl, {
    method: upper,
    headers,
    body: hasBody ? JSON.stringify(body) : undefined,
  });
}

export async function dispatchSealedRpc(
  original: NextRequest,
  payload: { o: number; m: string; i?: string; q?: string; b?: unknown }
): Promise<Response> {
  const entry = RPC_TABLE[payload.o];
  const upperMethod = payload.m.toUpperCase() as "GET" | "POST" | "PATCH" | "DELETE";
  if (!entry) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  const synthReq = buildSyntheticRequest(original, upperMethod, payload.q, payload.b);

  if (entry.kind === "static") {
    const fn = entry.handlers[upperMethod];
    if (!fn) {
      return NextResponse.json({ error: "Not Found" }, { status: 404 });
    }
    return fn(synthReq);
  }

  const id = typeof payload.i === "string" ? payload.i.trim() : "";
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }
  const fn = entry.handlers[upperMethod];
  if (!fn) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }
  return fn(synthReq, { params: Promise.resolve({ id }) });
}

export async function dispatchSealedUpload(
  original: NextRequest,
  opcode: number
): Promise<Response> {
  const fn = UPLOAD_TABLE[opcode];
  if (!fn) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }
  return fn(original);
}
