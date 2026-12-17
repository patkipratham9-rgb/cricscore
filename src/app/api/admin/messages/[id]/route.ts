import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { deleteContactMessage, updateContactMessage } from "@/lib/store";

const updateMessageSchema = z.object({
  status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]).optional(),
  admin_reply: z.string().max(3000).optional(),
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
    const parsed = updateMessageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid message update." },
        { status: 400 }
      );
    }

    const updated = await updateContactMessage(id, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Message not found." }, { status: 404 });
    }
    return NextResponse.json({ message: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update message." },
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
  const deleted = await deleteContactMessage(id);
  if (!deleted) {
    return NextResponse.json({ error: "Message not found." }, { status: 404 });
  }
  return NextResponse.json({ deleted: true });
}
