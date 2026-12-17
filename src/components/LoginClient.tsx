"use client";

import { Suspense, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  KeyRound,
  Lock,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import {
  apiFetch,
  OP_AUTH_LOGIN,
  OP_AUTH_REGISTER,
  OP_AUTH_VERIFY_2FA,
} from "@/lib/client-api";

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next");
  const reason = searchParams.get("reason");

  const [mode, setMode] = useState<"login" | "register">("login");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [regUsername, setRegUsername] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regDisplayName, setRegDisplayName] = useState("");
  const [regPassword, setRegPassword] = useState("");

  // Anti-bot honeypot trap fields (never visible to humans)
  const [honeypotWebsite, setHoneypotWebsite] = useState("");
  const [honeypotFax, setHoneypotFax] = useState("");

  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);

  // Admin 2FA step state
  const [requires2FA, setRequires2FA] = useState(false);
  const [pendingAdminUser, setPendingAdminUser] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [setupQr, setSetupQr] = useState<string | null>(null);
  const [setupSecret, setSetupSecret] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const reasonBanner: Record<string, string> = {
    auth_required: "Please sign in with an authorized account to access that portal.",
    session_expired: "Your session expired. Sign in again to continue.",
    admin_2fa_required:
      "Administrator access requires password verification plus 6-digit TOTP 2FA.",
  };

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (!turnstileToken) {
      setError("Please complete the human verification (Turnstile) check first.");
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch(OP_AUTH_LOGIN, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier,
          password,
          turnstileToken,
          website: honeypotWebsite,
          company_fax: honeypotFax,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Sign in failed.");
        setTurnstileReset((v) => v + 1);
        return;
      }

      if (data.requires2FA) {
        setRequires2FA(true);
        setPendingAdminUser(data.username || identifier);
        setSetupQr(data.setupQrDataUrl || null);
        setSetupSecret(data.setupSecret || null);
        setInfo(data.message || "Enter your 6-digit TOTP code.");
        return;
      }

      const target =
        nextPath && nextPath.startsWith("/") ? nextPath : data.redirectTo || "/dashboard";
      router.push(target);
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify2FA(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch(OP_AUTH_VERIFY_2FA, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: totpCode.trim(),
          website: honeypotWebsite,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "2FA verification failed.");
        return;
      }
      const target =
        nextPath && nextPath.startsWith("/admin") ? nextPath : data.redirectTo || "/admin";
      router.push(target);
      router.refresh();
    } catch {
      setError("Network error during 2FA verification.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!turnstileToken) {
      setError("Please complete the human verification (Turnstile) check first.");
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch(OP_AUTH_REGISTER, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: regUsername,
          email: regEmail,
          displayName: regDisplayName,
          password: regPassword,
          turnstileToken,
          website: honeypotWebsite,
          company_fax: honeypotFax,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Registration failed.");
        setTurnstileReset((v) => v + 1);
        return;
      }
      router.push(data.redirectTo || "/dashboard");
      router.refresh();
    } catch {
      setError("Network error during registration.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 transition hover:text-sky-300"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Live Broadcast</span>
          </Link>
          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#10B981]/40 bg-[#10B981]/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#10B981]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Hardened Auth · 2FA</span>
          </span>
        </div>

        <div className="broadcast-card overflow-hidden p-6 sm:p-7">
          {/* Header with Clickable Logo */}
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              aria-label="Cricscore Home"
              className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-[#1F2937] bg-[#0B121E] shadow-glow transition hover:border-[#2563EB]/70"
            >
              <Image
                src="/images/cricscore-logo.webp"
                alt="Cricscore Live & Auction Logo"
                width={56}
                height={56}
                priority
                className="h-full w-full object-cover"
              />
            </Link>
            <div>
              <h1 className="text-xl font-black tracking-tight text-white">
                {requires2FA
                  ? "Admin 2FA Verification"
                  : mode === "login"
                    ? "Cricscore Sign In"
                    : "Create Fan Account"}
              </h1>
              <p className="text-xs text-slate-400">
                {requires2FA
                  ? `Enter the 6-digit authenticator code for ${pendingAdminUser}`
                  : "Role-gated access for Admin, Team, Match Controller & Fans"}
              </p>
            </div>
          </div>

          {/* Mode Tabs */}
          {!requires2FA && (
            <div className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl border border-[#1F2937] bg-[#090D16] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className={`rounded-lg py-2 text-xs font-bold transition ${
                  mode === "login"
                    ? "bg-[#2563EB] text-white shadow-glow"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Credential Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setError(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
                  mode === "register"
                    ? "bg-[#2563EB] text-white shadow-glow"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Fan Sign Up
              </button>
            </div>
          )}

          {/* Reason / Info / Error Alerts */}
          {reason && reasonBanner[reason] && !error && !requires2FA && (
            <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              {reasonBanner[reason]}
            </div>
          )}
          {info && (
            <div className="mt-4 rounded-xl border border-sky-500/40 bg-sky-500/10 p-3 text-xs text-sky-200">
              {info}
            </div>
          )}
          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/50 bg-red-500/15 p-3 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 2: ADMIN TOTP 2FA FORM */}
          {requires2FA ? (
            <form onSubmit={handleVerify2FA} className="mt-5 space-y-4">
              {setupQr && (
                <div className="rounded-xl border border-slate-700 bg-[#080D18] p-4 text-center">
                  <p className="text-xs font-semibold text-amber-300">
                    Scan with Google Authenticator / Authy
                  </p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={setupQr}
                    alt="Admin TOTP QR Code"
                    className="mx-auto my-3 h-40 w-40 rounded-lg bg-white p-1.5"
                  />
                  {setupSecret && (
                    <p className="font-mono text-[11px] text-slate-400">
                      Secret: <span className="text-sky-300">{setupSecret}</span>
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  6-Digit TOTP Code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  autoFocus
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="000000"
                  className="broadcast-input text-center font-mono text-2xl font-bold tracking-[0.45em]"
                />
              </div>

              <button
                type="submit"
                disabled={loading || totpCode.length !== 6}
                className="broadcast-btn-primary w-full"
              >
                <KeyRound className="h-4 w-4" />
                <span>{loading ? "Verifying TOTP..." : "Verify & Enter Admin Command"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRequires2FA(false);
                  setTotpCode("");
                  setError(null);
                  setTurnstileReset((v) => v + 1);
                }}
                className="broadcast-btn-secondary w-full text-xs"
              >
                Cancel &amp; Use Different Account
              </button>
            </form>
          ) : mode === "login" ? (
            /* STEP 1: CREDENTIAL LOGIN FORM */
            <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4">
              {/* Hidden Honeypot Anti-Bot Fields */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -left-[9999px] h-0 w-0 overflow-hidden opacity-0"
              >
                <input
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypotWebsite}
                  onChange={(e) => setHoneypotWebsite(e.target.value)}
                />
                <input
                  type="text"
                  name="company_fax"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypotFax}
                  onChange={(e) => setHoneypotFax(e.target.value)}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Username or Email
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="User name"
                  className="broadcast-input"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Password
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="broadcast-input"
                />
              </div>

              <TurnstileWidget
                onVerify={setTurnstileToken}
                resetSignal={turnstileReset}
              />

              <button
                type="submit"
                disabled={loading}
                className="broadcast-btn-primary w-full"
              >
                <Lock className="h-4 w-4" />
                <span>{loading ? "Authenticating..." : "Sign In Securely"}</span>
              </button>
            </form>
          ) : (
            /* PUBLIC FAN REGISTRATION FORM */
            <form onSubmit={handleRegisterSubmit} className="mt-5 space-y-3.5">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -left-[9999px] h-0 w-0 overflow-hidden opacity-0"
              >
                <input
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypotWebsite}
                  onChange={(e) => setHoneypotWebsite(e.target.value)}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={regDisplayName}
                  onChange={(e) => setRegDisplayName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="broadcast-input"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Username
                  </label>
                  <input
                    type="text"
                    required
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    placeholder="alex_fan"
                    className="broadcast-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Email
                  </label>
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="alex@example.com"
                    className="broadcast-input"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Password (min 8 chars, Aa1)
                </label>
                <input
                  type="password"
                  required
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="StrongPass2026"
                  className="broadcast-input"
                />
              </div>

              <TurnstileWidget
                onVerify={setTurnstileToken}
                resetSignal={turnstileReset}
              />

              <button
                type="submit"
                disabled={loading}
                className="broadcast-btn-primary w-full"
              >
                <UserPlus className="h-4 w-4" />
                <span>{loading ? "Hashing & Creating..." : "Create Fan Account"}</span>
              </button>
            </form>
          )}

          {/* Security Footer */}
          <div className="mt-5 border-t border-slate-800/80 pt-4 text-[11px] text-slate-400">
            <p className="flex items-center justify-between">
              <span>Account protection and session security active</span>
              <span className="font-mono text-sky-400">Encrypted Session</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoginClient() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-slate-400">
          Loading authentication gate...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
