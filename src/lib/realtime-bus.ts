import { EventEmitter } from "events";

export interface RealtimeBroadcastEvent {
  topic:
    | "matches"
    | "balls"
    | "auction"
    | "teams"
    | "players"
    | "config"
    | "contact"
    | "alerts"
    | "notifications";
  action: string;
  entityId?: string;
  version: number;
  timestamp: string;
}

const globalForRealtime = globalThis as unknown as {
  __apexRealtimeBus?: EventEmitter;
  __apexRealtimeVersion?: number;
};

export const realtimeBus =
  globalForRealtime.__apexRealtimeBus ??
  (() => {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(500);
    globalForRealtime.__apexRealtimeBus = emitter;
    return emitter;
  })();

export function getRealtimeVersion(): number {
  return globalForRealtime.__apexRealtimeVersion ?? 1;
}

export function emitRealtimeEvent(
  topic: RealtimeBroadcastEvent["topic"],
  action: string,
  entityId?: string
): void {
  const nextVersion = (globalForRealtime.__apexRealtimeVersion ?? 1) + 1;
  globalForRealtime.__apexRealtimeVersion = nextVersion;

  const event: RealtimeBroadcastEvent = {
    topic,
    action,
    entityId,
    version: nextVersion,
    timestamp: new Date().toISOString(),
  };
  realtimeBus.emit("broadcast", event);
}
