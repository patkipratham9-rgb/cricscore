import fs from "fs/promises";
import path from "path";
import { NextResponse, type NextRequest } from "next/server";
import { getCloudflareEnv } from "@/lib/cloudflare-env";

const SAFE_FILENAME_RE = /^[a-f0-9-]{36}\.(jpg|png|webp)$/;

const EXT_TO_CONTENT_TYPE: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params;
  if (!SAFE_FILENAME_RE.test(filename)) {
    return NextResponse.json({ error: "Invalid filename." }, { status: 400 });
  }

  const ext = filename.split(".").pop() || "jpg";
  const cfEnv = await getCloudflareEnv();
  if (cfEnv?.MEDIA_KV) {
    const kvRes = await cfEnv.MEDIA_KV.getWithMetadata<{ contentType?: string }>(
      `p:${filename}`,
      "arrayBuffer"
    );
    if (!kvRes.value) {
      return NextResponse.json({ error: "Photo not found." }, { status: 404 });
    }
    return new NextResponse(kvRes.value, {
      status: 200,
      headers: {
        "Content-Type":
          kvRes.metadata?.contentType || EXT_TO_CONTENT_TYPE[ext] || "image/jpeg",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const filePath = path.join(
    process.cwd(),
    ".local-data",
    "uploads",
    "player-photos",
    filename
  );

  try {
    const fileBuf = await fs.readFile(filePath);
    return new NextResponse(fileBuf, {
      status: 200,
      headers: {
        "Content-Type": EXT_TO_CONTENT_TYPE[ext] || "image/jpeg",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  }
}
