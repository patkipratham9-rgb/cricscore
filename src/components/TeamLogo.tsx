"use client";

import { useState } from "react";

interface TeamLogoProps {
  name: string;
  shortCode: string;
  logoUrl?: string | null;
  primaryColor?: string;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<TeamLogoProps["size"]>, string> = {
  xs: "h-6 w-6 rounded-md text-[10px]",
  sm: "h-7 w-7 rounded-lg text-[11px]",
  md: "h-10 w-10 rounded-xl text-xs",
  lg: "h-11 w-11 rounded-xl text-sm",
  xl: "h-14 w-14 rounded-2xl text-lg",
};

export function TeamLogo({
  name,
  shortCode,
  logoUrl,
  primaryColor = "#1D4ED8",
  size = "md",
  className = "",
}: TeamLogoProps) {
  const [imgError, setImgError] = useState(false);
  const cleanUrl = logoUrl?.trim() || "";
  const showLogo = Boolean(cleanUrl) && !imgError;

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden font-black text-[#0F172A] dark:ring-1 dark:ring-white/15 ${SIZE_CLASSES[size]} ${className}`}
      style={{
        backgroundColor: showLogo ? "#FFFFFF" : `${primaryColor}1F`,
        border: `1px solid ${primaryColor}55`,
      }}
    >
      {showLogo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={cleanUrl}
          alt={`${name} logo`}
          loading="lazy"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span className="select-none">{shortCode || "TM"}</span>
      )}
    </span>
  );
}
