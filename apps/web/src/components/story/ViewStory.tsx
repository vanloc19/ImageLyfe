import React from "react";
import { Eye } from "lucide-react";

export default function ViewStory({
  uniqueViewerCount,
  previewAvatars = [],
  onClick,
  inline = false,
}: {
  uniqueViewerCount: number;
  previewAvatars?: string[];
  onClick?: () => void;
  inline?: boolean;
}) {
  return (
    <div
      style={
        inline
          ? {
              position: "relative",
              zIndex: 2,
              pointerEvents: "auto",
            }
          : {
              position: "absolute",
              left: 14,
              bottom: 14,
              zIndex: 30,
              pointerEvents: "auto",
            }
      }
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick?.();
        }}
        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md border border-white/15 text-white text-ig-meta sm:text-ig-body font-semibold shadow-md transition-all duration-150 cursor-pointer"
        aria-label={`Xem danh sách ${uniqueViewerCount} người đã xem tin`}
      >
        {previewAvatars.length > 0 ? (
          <span className="flex items-center -space-x-1.5">
            {previewAvatars.slice(0, 3).map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${src}-${i}`}
                src={src}
                alt=""
                className="w-5 h-5 rounded-full object-cover ring-1 ring-black/70"
              />
            ))}
          </span>
        ) : (
          <Eye className="w-4 h-4 text-white/90" />
        )}
        <span>{uniqueViewerCount} lượt xem</span>
      </button>
    </div>
  );
}
