/**
 * Free Hit / No-Ball Broadcast Siren Player
 * Uses the custom uploaded stadium siren clip at /audio/free-hit-siren.mp3.
 */

const FREE_HIT_AUDIO_SRC = "/audio/free-hit-siren.mp3";

let sharedAudioEl: HTMLAudioElement | null = null;
let activeStopFn: (() => void) | null = null;

function getAudioElement(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio(FREE_HIT_AUDIO_SRC);
    sharedAudioEl.preload = "auto";
  }
  return sharedAudioEl;
}

export function stopActiveSiren(): void {
  if (activeStopFn) {
    activeStopFn();
    activeStopFn = null;
  }
}

/**
 * Plays the custom Free Hit / No-Ball siren audio cleanly from the beginning.
 */
export function playNoBallSiren(durationSeconds = 5): () => void {
  stopActiveSiren();

  const audio = getAudioElement();
  if (!audio) return () => {};

  let stopped = false;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (stopTimer) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch {
      // ignore media state errors
    }
    if (activeStopFn === stop) {
      activeStopFn = null;
    }
  };

  activeStopFn = stop;

  try {
    audio.pause();
    audio.currentTime = 0;
    audio.volume = 0.9;
    audio.loop = false;

    const handleEnded = () => {
      audio.removeEventListener("ended", handleEnded);
      stop();
    };
    audio.addEventListener("ended", handleEnded);

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        // Browser autoplay policy blocked unmuted playback before user gesture
        stop();
      });
    }

    stopTimer = setTimeout(() => {
      audio.removeEventListener("ended", handleEnded);
      stop();
    }, Math.max(4200, durationSeconds * 1000));
  } catch {
    stop();
  }

  return stop;
}
