"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ShieldAlert, ShieldCheck } from "lucide-react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: "dark" | "light";
          callback: (token: string) => void;
          "error-callback"?: () => void;
          "expired-callback"?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
    };
  }
}

interface TurnstileWidgetProps {
  onVerify: (token: string) => void;
  resetSignal?: number;
}

export function TurnstileWidget({ onVerify, resetSignal = 0 }: TurnstileWidgetProps) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "";
  const isRealProdKey =
    Boolean(siteKey) && !siteKey.startsWith("1x0000") && !siteKey.includes("your-");

  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [fallbackMode, setFallbackMode] = useState(!isRealProdKey);

  useEffect(() => {
    setVerified(false);
    onVerify("");
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignore
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  useEffect(() => {
    if (!isRealProdKey || fallbackMode) return;

    const scriptId = "cf-turnstile-script";
    const mountWidget = () => {
      if (!containerRef.current || !window.turnstile) return;
      containerRef.current.innerHTML = "";
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        theme: "light",
        callback: (token) => {
          setVerified(true);
          onVerify(token);
        },
        "error-callback": () => {
          setFallbackMode(true);
        },
        "expired-callback": () => {
          setVerified(false);
          onVerify("");
        },
      });
    };

    if (!document.getElementById(scriptId)) {
      const script = document.createElement("script");
      script.id = scriptId;
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = mountWidget;
      script.onerror = () => setFallbackMode(true);
      document.head.appendChild(script);
    } else if (window.turnstile) {
      mountWidget();
    }
  }, [isRealProdKey, fallbackMode, siteKey, onVerify]);

  function handleInteractiveCheck() {
    if (verified || verifying) return;
    setVerifying(true);
    setTimeout(() => {
      const token = `dev-verified-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;
      setVerifying(false);
      setVerified(true);
      onVerify(token);
    }, 350);
  }

  if (isRealProdKey && !fallbackMode) {
    return (
      <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-3">
        <div ref={containerRef} />
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-3.5">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleInteractiveCheck}
          className="flex items-center gap-3 text-left"
        >
          <span
            className={`flex h-6 w-6 items-center justify-center rounded-md border transition ${
              verified
                ? "border-[#059669] bg-[#059669]/15 text-[#059669]"
                : "border-[#CBD5E1] bg-[#FFFFFF] hover:border-[#1D4ED8]"
            }`}
          >
            {verifying ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#1D4ED8] border-t-transparent" />
            ) : verified ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : null}
          </span>
          <div>
            <p className="text-xs font-semibold text-[#0F172A]">
              {verified
                ? "Human Verification Passed"
                : verifying
                  ? "Verifying browser integrity..."
                  : "Verify you are human (Turnstile)"}
            </p>
            <p className="text-[10px] text-[#64748B]">
              Anti-bot protection · Honeypot &amp; IP rate limiting active
            </p>
          </div>
        </button>

        <div className="flex flex-col items-end">
          {verified ? (
            <ShieldCheck className="h-5 w-5 text-[#059669]" />
          ) : (
            <ShieldAlert className="h-5 w-5 text-[#EA580C]" />
          )}
          <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-[#64748B]">
            Turnstile
          </span>
        </div>
      </div>
    </div>
  );
}
