import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { hashPassword, validatePasswordStrength } from "@/lib/security/password";
import { createUser, deleteUser, listUsers, sanitizeUser } from "@/lib/store";

const createControllerSchema = z.object({
  username: z
    .string()
    .min(3)
    .max(50)
    .regex(/^[a-zA-Z0-9_.-]+$/),
  email: z.string().email(),
  display_name: z.string().min(2).max(120),
  password: z.string().min(8).max(128),
  designation: z.enum(["REFEREE", "CONTROLLER"]).optional(),
});

export async function GET() {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;
  const controllers = await listUsers("CONTROLLER");
  return NextResponse.json({ controllers });
}

export async function POST(request: NextRequest) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = createControllerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid controller details." },
        { status: 400 }
      );
    }

    const pwErr = validatePasswordStrength(parsed.data.password);
    if (pwErr) return NextResponse.json({ error: pwErr }, { status: 400 });

    const hash = await hashPassword(parsed.data.password);
    const roleSuffix =
      parsed.data.designation === "REFEREE"
        ? "Match Referee"
        : parsed.data.designation === "CONTROLLER"
          ? "Match Controller"
          : null;
    const rawDisplay = parsed.data.display_name.trim();
    const finalDisplayName =
      roleSuffix && !rawDisplay.toLowerCase().includes(roleSuffix.toLowerCase())
        ? `${rawDisplay} (${roleSuffix})`
        : rawDisplay;

    const created = await createUser({
      username: parsed.data.username,
      email: parsed.data.email,
      display_name: finalDisplayName,
      password_hash: hash,
      role: "CONTROLLER",
    });

    return NextResponse.json({ controller: sanitizeUser(created) }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create controller." },
      { status: 400 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  const id = request.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Controller ID is required." }, { status: 400 });
  }
  const ok = await deleteUser(id);
  return NextResponse.json({ deleted: ok });
}
