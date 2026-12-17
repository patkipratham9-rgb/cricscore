import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { requireRole } from "@/lib/security/auth-guard";
import { buildOtpAuthUri, generateTotpSecret } from "@/lib/security/totp";
import { findUserById, updateUser } from "@/lib/store";

export async function GET() {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  const user = await findUserById(guard.session.sub);
  if (!user) {
    return NextResponse.json({ error: "Admin user not found." }, { status: 404 });
  }

  let secret = user.totp_secret;
  if (!secret) {
    secret = generateTotpSecret();
    await updateUser(user.id, { totp_secret: secret, totp_enabled: true });
  }

  const uri = buildOtpAuthUri(user.username, secret, "Cricscore");
  const qrDataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });

  return NextResponse.json(
    {
      username: user.username,
      totpEnabled: user.totp_enabled,
      secret,
      qrDataUrl,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
      },
    }
  );
}
