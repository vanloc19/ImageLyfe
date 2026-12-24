import React from "react";
import { ChevronRight } from "lucide-react";

interface SettingItemProps {
  label: string | React.ReactNode;
  noHover?: boolean;
}

export default function SettingItem({
  label,
  noHover = false,
}: SettingItemProps) {
  return (
    <div
      className={`flex items-center justify-between p-4 rounded-lg transition-colors
        ${noHover ? "" : "hover:bg-[var(--ig-hover-overlay)] cursor-pointer"}`}
    >
      <div className="text-[var(--ig-primary-text)] text-ig-body w-full">{label}</div>
      {typeof label === "string" && (
        <ChevronRight size={18} className="text-[var(--ig-secondary-text)] shrink-0" />
      )}
    </div>
  );
}
