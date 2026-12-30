import { useState } from "react";

interface AvatarProps {
  src: string;
  alt: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES = {
  sm: "w-5 h-5 text-[10px]",
  md: "w-9 h-9 text-xs",
  lg: "w-10 h-10 text-sm",
};

export function Avatar({ src, alt, size = "lg", className = "" }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const initial = alt.trim().charAt(0).toUpperCase() || "K";

  if (failed || !src) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} rounded-full bg-[#5865F2] text-white font-semibold flex items-center justify-center shrink-0 select-none ${className}`}
        aria-label={alt}
      >
        {initial}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${SIZE_CLASSES[size]} rounded-full object-cover shrink-0 bg-[#1A1F2A] ${className}`}
    />
  );
}
