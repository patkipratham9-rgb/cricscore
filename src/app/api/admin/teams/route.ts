import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { hashPassword, validatePasswordStrength } from "@/lib/security/password";
import { createTeam, createUser, listTeams, sanitizeUser } from "@/lib/store";

const createTeamSchema = z.object({
  name: z.string().min(2).max(120),
  short_code: z.string().min(2).max(6),
  logo_url: z.string().max(1000).optional(),
  primary_color: z.string().min(4).max(24).optional(),
  secondary_color: z.string().min(4).max(24).optional(),
  motto: z.string().max(200).optional(),
  principal_name: z.string().min(2).max(120),
  principal_email: z.string().email().optional().or(z.literal("")),
  principal_phone: z.string().max(40).optional(),
  purse_limit: z.number().int().min(0).optional(),
  // Dedicated Team Login Credentials (hashed with bcryptjs rounds=12)
  login_username: z
    .string()
    .min(3)
    .max(50)
    .regex(/^[a-zA-Z0-9_.-]+$/),
  login_email: z.string().email(),
  login_password: z.string().min(8).max(128),
});

export async function GET() {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;
  const teams = await listTeams();
  return NextResponse.json({ teams });
}

export async function POST(request: NextRequest) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = createTeamSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid team payload." },
        { status: 400 }
      );
    }

    const pwErr = validatePasswordStrength(parsed.data.login_password);
    if (pwErr) {
      return NextResponse.json({ error: pwErr }, { status: 400 });
    }

    const logoUrl = parsed.data.logo_url?.trim() || "";
    if (
      logoUrl &&
      !logoUrl.startsWith("/m/t/") &&
      !logoUrl.startsWith("/_m/t/") &&
      !logoUrl.startsWith("/api/uploads/team-logo/") &&
      !logoUrl.startsWith("https://")
    ) {
      return NextResponse.json(
        { error: "Invalid team logo URL." },
        { status: 400 }
      );
    }

    const team = await createTeam({
      name: parsed.data.name,
      short_code: parsed.data.short_code,
      logo_url: logoUrl,
      primary_color: parsed.data.primary_color,
      secondary_color: parsed.data.secondary_color,
      motto: parsed.data.motto,
      principal_name: parsed.data.principal_name,
      principal_email: parsed.data.principal_email || "",
      principal_phone: parsed.data.principal_phone || "",
      purse_limit: parsed.data.purse_limit,
    });

    const passwordHash = await hashPassword(parsed.data.login_password);
    const account = await createUser({
      username: parsed.data.login_username,
      email: parsed.data.login_email,
      password_hash: passwordHash,
      role: "TEAM",
      display_name: `${team.name} Portal`,
      team_id: team.id,
    });

    return NextResponse.json(
      { team, account: sanitizeUser(account) },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create team." },
      { status: 400 }
    );
  }
}
