import type { NextRequest } from "next/server";
import {
  getRealtimeVersion,
  realtimeBus,
  type RealtimeBroadcastEvent,
} from "@/lib/realtime-bus";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const encoder = new TextEncoder();
  let cleanupFn: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;

      const safeEnqueue = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
          cleanupFn?.();
        }
      };

      const send = (event: string, data: unknown) => {
        safeEnqueue(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };

      // Flush proxy / CDN / tunnel buffers immediately; never emit internal table or entity IDs
      safeEnqueue(`: open ${" ".repeat(2048)}\nretry: 1000\n\n`);
      send("connected", {
        v: getRealtimeVersion(),
        t: Date.now(),
      });

      const onBroadcast = (payload: RealtimeBroadcastEvent) => {
        send("update", {
          v: payload.version,
          t: Date.now(),
        });
      };

      realtimeBus.on("broadcast", onBroadcast);

      const heartbeat = setInterval(() => {
        safeEnqueue(`: ka ${Date.now()}\n\n`);
      }, 10000);

      cleanupFn = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        realtimeBus.off("broadcast", onBroadcast);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      request.signal.addEventListener("abort", () => {
        cleanupFn?.();
      });
    },
    cancel() {
      cleanupFn?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      Connection: "keep-alive",
      "Content-Encoding": "none",
      "X-Accel-Buffering": "no",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}
