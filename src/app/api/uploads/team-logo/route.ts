import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { NextResponse, type NextRequest } from "next/server";
import { getCloudflareEnv } from "@/lib/cloudflare-env";
import { requireRole } from "@/lib/security/auth-guard";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function matchesImageMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.length < 12) return false;
  if (mime === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/png") {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  }
  if (mime === "image/webp") {
    return (
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

export async function POST(request: NextRequest) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Logo image file is required." },
        { status: 400 }
      );
    }

    const ext = ALLOWED_MIME_TO_EXT[file.type];
    if (!ext) {
      return NextResponse.json(
        { error: "Unsupported format. Upload a JPG, PNG, or WebP logo." },
        { status: 400 }
      );
    }

    if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "Logo must be between 1 byte and 5 MB." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (!matchesImageMagicBytes(buffer, file.type)) {
      return NextResponse.json(
        { error: "Invalid image signature. Upload a genuine JPG, PNG, or WebP." },
        { status: 400 }
      );
    }

    const fileName = `${crypto.randomUUID()}.${ext}`;
    const sb = getSupabaseServerClient();

    if (sb) {
      const storagePath = `logos/${fileName}`;
      const { error: uploadErr } = await sb.storage
        .from("team-logos")
        .upload(storagePath, buffer, {
          contentType: file.type,
          upsert: false,
          cacheControl: "31536000",
        });

      if (uploadErr) {
        return NextResponse.json(
          { error: `Supabase Storage upload failed: ${uploadErr.message}` },
          { status: 500 }
        );
      }

      const { data: pub } = sb.storage
        .from("team-logos")
        .getPublicUrl(storagePath);

      return NextResponse.json(
        {
          logoUrl: pub.publicUrl,
          storage: "supabase",
          fileName,
        },
        { status: 201 }
      );
    }

    // Cloudflare Workers KV media storage
    const cfEnv = await getCloudflareEnv();
    if (cfEnv?.MEDIA_KV) {
      await cfEnv.MEDIA_KV.put(`t:${fileName}`, buffer, {
        metadata: { contentType: file.type },
      });
      return NextResponse.json(
        {
          logoUrl: `/m/t/${fileName}`,
          storage: "kv",
          fileName,
        },
        { status: 201 }
      );
    }

    const uploadDir = path.join(
      process.cwd(),
      ".local-data",
      "uploads",
      "team-logos"
    );
    await fs.mkdir(uploadDir, { recursive: true });
    await fs.writeFile(path.join(uploadDir, fileName), buffer);

    return NextResponse.json(
      {
        logoUrl: `/m/t/${fileName}`,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Team logo upload failed." },
      { status: 500 }
    );
  }
}
