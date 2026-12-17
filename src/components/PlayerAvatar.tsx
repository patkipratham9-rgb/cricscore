"use client";

import { useState } from "react";

interface PlayerAvatarProps {
  name: string;
  photoUrl?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  accentColor?: string;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PlayerAvatarProps["size"]>, string> = {
  sm: "h-10 w-10 text-xs",
  md: "h-12 w-12 text-xs",
  lg: "h-20 w-20 text-lg",
  xl: "h-28 w-28 sm:h-32 sm:w-32 text-2xl",
};

function getInitials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

export function PlayerAvatar({
  name,
  photoUrl,
  size = "md",
  accentColor = "#1D4ED8",
  className = "",
}: PlayerAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const cleanUrl = photoUrl?.trim() || "";
  const showPhoto = Boolean(cleanUrl) && !imgError;

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-xl border bg-[#EEF2F7] flex items-center justify-center font-display font-black text-[#0F172A] ${SIZE_CLASSES[size]} ${className}`}
      style={{
        borderColor: `${accentColor}66`,
        backgroundColor: showPhoto ? "#EEF2F7" : `${accentColor}1F`,
      }}
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={cleanUrl}
          alt={name}
          loading="lazy"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <span className="select-none tracking-wider">{getInitials(name) || "PL"}</span>
      )}
    </div>
  );
}
