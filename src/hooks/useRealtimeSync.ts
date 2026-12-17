"use client";

import { useEffect, useRef, useState } from "react";
import { REALTIME_STREAM_URL } from "@/lib/client-api";

export type RealtimeStatus = "connecting" | "sse-live" | "polling";

const BROADCAST_CHANNEL_NAME = "cs-sync-ch";

export function notifyLiveUpdate(topic = "all"): void {
  if (typeof window === "undefined") return;
  try {
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      ch.postMessage({ t: Date.now() });
      ch.close();
    }
    window.localStorage.setItem("cs_sync_ts", `${topic}:${Date.now()}`);
  } catch {
    // ignore storage/channel errors
  }
}

/**
 * Cloaked server-bridged real-time synchronization:
 * - Zero direct browser-to-database connections or exposed table names
 * - Uses opaque same-origin SSE gateway + BroadcastChannel + safety sync
 */
export function useRealtimeSync(onUpdate: () => void): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  const callbackRef = useRef(onUpdate);
  callbackRef.current = onUpdate;

  useEffect(() => {
    let inFlight = false;
    let queued = false;
    let sseHealthy = false;

    const triggerImmediate = () => {
      if (inFlight) {
        queued = true;
        return;
      }
      inFlight = true;
      Promise.resolve(callbackRef.current())
        .catch(() => {})
        .finally(() => {
          inFlight = false;
          if (queued) {
            queued = false;
            setTimeout(triggerImmediate, 40);
          }
        });
    };

    // 1. Opaque same-origin Server-Sent Events stream (server bridges DB changes)
    let eventSource: EventSource | null = null;
    if (typeof window !== "undefined" && "EventSource" in window) {
      eventSource = new EventSource(REALTIME_STREAM_URL);
      eventSource.addEventListener("connected", () => {
        sseHealthy = true;
        setStatus("sse-live");
      });
      eventSource.addEventListener("update", () => {
        sseHealthy = true;
        triggerImmediate();
      });
      eventSource.onerror = () => {
        sseHealthy = false;
        setStatus("polling");
      };
    }

    // 2. Same-browser 0ms BroadcastChannel + storage cross-tab sync
    let broadcastChannel: BroadcastChannel | null = null;
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        broadcastChannel.onmessage = () => {
          triggerImmediate();
        };
      } catch {
        // ignore
      }
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === "cs_sync_ts") {
        triggerImmediate();
      }
    };
    window.addEventListener("storage", onStorage);

    // 3. Instant refresh when tab regains focus or becomes visible
    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        triggerImmediate();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("focus", onVisibilityOrFocus);

    // 4. Safety live polling loop (1.2s fallback when SSE drops, 2.4s safety reconciliation)
    let tickCount = 0;
    const pollInterval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      tickCount += 1;
      if (!sseHealthy) {
        triggerImmediate();
      } else if (tickCount % 2 === 0) {
        triggerImmediate();
      }
    }, 1200);

    return () => {
      clearInterval(pollInterval);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("focus", onVisibilityOrFocus);
      if (broadcastChannel) broadcastChannel.close();
      if (eventSource) {
        eventSource.close();
      }
    };
  }, []);

  return status;
}
