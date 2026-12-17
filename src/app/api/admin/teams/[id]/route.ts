import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { hashPassword, validatePasswordStrength } from "@/lib/security/password";
import {
  deleteTeam,
  listUsers,
  updateTeam,
  updateUser,
} from "@/lib/store";

const updateTeamSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  short_code: z.string().min(2).max(6).optional(),
  logo_url: z.string().max(1000).optional(),
  primary_color: z.string().optional(),
  secondary_color: z.string().optional(),
  motto: z.string().max(200).optional(),
  principal_name: z.string().max(120).optional(),
  principal_email: z.string().max(160).optional(),
  principal_phone: z.string().max(40).optional(),
  purse_limit: z.number().int().min(0).optional(),
  purse_remaining: z.number().int().min(0).optional(),
  new_login_password: z.string().min(8).max(128).optional().or(z.literal("")),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateTeamSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid team update." },
        { status: 400 }
      );
    }

    const { new_login_password, ...teamPatch } = parsed.data;
    const updated = await updateTeam(id, teamPatch);
    if (!updated) {
      return NextResponse.json({ error: "Team not found." }, { status: 404 });
    }

    if (new_login_password) {
      const pwErr = validatePasswordStrength(new_login_password);
      if (pwErr) return NextResponse.json({ error: pwErr }, { status: 400 });
      const teamUsers = await listUsers("TEAM");
      const teamAccount = teamUsers.find((u) => u.team_id === id);
      if (teamAccount) {
        const hash = await hashPassword(new_login_password);
        await updateUser(teamAccount.id, {
          password_hash: hash,
          failed_login_attempts: 0,
          locked_until: null,
        });
      }
    }

    return NextResponse.json({ team: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update team." },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  const { id } = await context.params;
  const result = await deleteTeam(id);
  if (!result.deleted) {
    return NextResponse.json({ error: "Team not found." }, { status: 404 });
  }
  return NextResponse.json(result);
}
