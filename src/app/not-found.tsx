import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Compass, Gavel, LayoutDashboard, Mail } from "lucide-react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Footer } from "@/components/Footer";

export const metadata: Metadata = {
  title: "404: Page Not Found",
  description:
    "The requested Cricscore tournament page could not be found. Return to the Live Broadcast Hub or contact support.",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-[#090D16] text-slate-100">
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-4 py-14 sm:px-6">
        <div className="mb-6">
          <Breadcrumbs
            items={[
              { label: "Home", href: "/dashboard" },
              { label: "404 Not Found" },
            ]}
          />
        </div>

        <div className="broadcast-card relative overflow-hidden p-8 text-center sm:p-12">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-1.5"
            style={{
              background: "linear-gradient(90deg, #2563EB 0%, #F97316 55%, #EF4444 100%)",
            }}
          />

          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/15 text-[#EF4444]">
            <Compass className="h-8 w-8" />
          </div>

          <p className="mt-5 font-mono text-xs font-bold uppercase tracking-[0.25em] text-[#F97316]">
            ERROR 404 · OUT OF BOUNDS
          </p>
          <h1 className="mt-2 font-display text-3xl font-bold text-white sm:text-4xl">
            Page Not Found
          </h1>
          <p className="mx-auto mt-3 max-w-lg text-sm text-slate-400">
            The requested match, portal, or page does not exist or has moved. Use
            the links below to return to the live scoreboard or sign in.
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link href="/dashboard" className="broadcast-btn-primary">
              <LayoutDashboard className="h-4 w-4" />
              <span>Return to Live Broadcast</span>
            </Link>
            <Link href="/login" className="broadcast-btn-secondary">
              <Gavel className="h-4 w-4 text-[#F97316]" />
              <span>Role Sign In</span>
            </Link>
            <Link href="/contact" className="broadcast-btn-secondary">
              <Mail className="h-4 w-4 text-[#10B981]" />
              <span>Contact Support</span>
            </Link>
          </div>

          <div className="mt-6">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 transition hover:text-[#2563EB]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Cricscore Home</span>
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
