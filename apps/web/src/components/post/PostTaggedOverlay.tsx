"use client";

import { useState } from "react";
import { User } from "lucide-react";
import type { TaggedUser } from "@/types/Home";

interface PostTaggedOverlayProps {
  taggedUsers?: TaggedUser[];
  onSelectUser: (username: string) => void;
}

export default function PostTaggedOverlay({
  taggedUsers,
  onSelectUser,
}: PostTaggedOverlayProps) {
  const [open, setOpen] = useState(false);

  if (!Array.isArray(taggedUsers) || taggedUsers.length === 0) {
    return null;
  }

  return (
    <div
      className="absolute left-3 bottom-3 z-[4] flex flex-col items-start gap-2"
      onClick={(e) => e.stopPropagation()}
    >
      {open && (
        <div
          role="list"
          aria-label="Người được gắn thẻ trong bài viết"
          className="flex flex-wrap gap-1.5 max-w-[260px] p-2 rounded-lg"
          style={{
            backgroundColor: "var(--ig-elevated-background)",
            border: "1px solid var(--ig-elevated-separator)",
            boxShadow: "var(--ig-strong-shadow)",
          }}
        >
          {taggedUsers.map((u) => (
            <button
              key={u._id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onSelectUser(u.username);
              }}
              className="px-2.5 py-1 rounded-md text-ig-meta font-semibold cursor-pointer hover:bg-[var(--ig-hover-overlay)] transition-colors"
              style={{
                backgroundColor: "var(--ig-secondary-background)",
                color: "var(--ig-primary-text)",
              }}
            >
              @{u.username}
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        aria-label={`Xem ${taggedUsers.length} người được gắn thẻ`}
        aria-expanded={open}
        title="Xem người được gắn thẻ"
        className="w-7 h-7 rounded-full inline-flex items-center justify-center cursor-pointer transition-opacity hover:opacity-90"
        style={{
          backgroundColor: "rgba(0, 0, 0, 0.72)",
          color: "#ffffff",
          border: "1px solid rgba(255, 255, 255, 0.18)",
        }}
      >
        <User size={14} />
      </button>
    </div>
  );
}
