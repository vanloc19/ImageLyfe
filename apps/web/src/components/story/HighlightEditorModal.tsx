"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Film, ImagePlus, Loader2, Trash2, X } from "lucide-react";
import {
  createHighlight,
  type Highlight,
  type HighlightItem,
} from "@/services/HighlightService";
import { getUserPosts } from "@/services/PostService";
import { getOptimizedImageUrl } from '@/utils/mediaUrl';
import ActionOverlay, { SUCCESS_HOLD_MS } from '@/components/common/ActionOverlay';

interface HighlightEditorModalProps {
  profileId: string;
  username: string;
  onClose: () => void;
  onCreated: (created: Highlight) => void;
}

type LocalUploadItem = {
  id: string;
  file: File;
  previewUrl: string;
  mediaType: "image" | "video";
};

export default function HighlightEditorModal({
  profileId,
  username,
  onClose,
  onCreated,
}: HighlightEditorModalProps) {
  const [title, setTitle] = useState("");
  const [uploads, setUploads] = useState<LocalUploadItem[]>([]);
  const [userMedia, setUserMedia] = useState<HighlightItem[]>([]);
  const [selectedUrls, setSelectedUrls] = useState<Set<string>>(new Set());
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState<Highlight>();
  const submission = useRef<{key:string;id:string} | null>(null);
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => { onCreated(saved); onClose(); }, SUCCESS_HOLD_MS);
    return () => clearTimeout(timer);
  }, [saved, onCreated, onClose]);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingPosts(true);
    void getUserPosts({ userId: profileId, username })
      .then((posts) => {
        if (cancelled || !Array.isArray(posts)) return;
        const pool: HighlightItem[] = [];
        const seen = new Set<string>();
        for (const p of posts) {
          if (Array.isArray(p.media) && p.media.length > 0) {
            for (const m of p.media) {
              if (m?.url && !seen.has(m.url)) {
                seen.add(m.url);
                pool.push({
                  media: m.url,
                  mediaType: m.type === "video" ? "video" : "image",
                  caption: p.caption || "",
                });
              }
            }
          } else if (p.fileUrl && !seen.has(p.fileUrl)) {
            seen.add(p.fileUrl);
            pool.push({
              media: p.fileUrl,
              mediaType: p.type === "video" ? "video" : "image",
              caption: p.caption || "",
            });
          }
        }
        setUserMedia(pool);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingPosts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [profileId, username]);

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const mapped: LocalUploadItem[] = files.map((file, idx) => ({
      id: `${Date.now()}_${idx}_${file.name}`,
      file,
      previewUrl: URL.createObjectURL(file),
      mediaType: file.type.startsWith("video/") ? "video" : "image",
    }));
    setUploads((prev) => [...prev, ...mapped].slice(0, 12));
    setError("");
    e.target.value = "";
  };

  const toggleExisting = (url: string) => {
    setSelectedUrls((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
    setError("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const pickedItems = userMedia.filter((m) => selectedUrls.has(m.media));
    if (pickedItems.length === 0 && uploads.length === 0) {
      setError("Hãy chọn hoặc tải lên ít nhất 1 ảnh/video.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const key = JSON.stringify([title, [...selectedUrls], uploads.map(u => u.id)]);
      if (submission.current?.key !== key) submission.current = {key, id:crypto.randomUUID()};
      const created = await createHighlight({
        title: title.trim() || "Tin nổi bật",
        items: pickedItems,
        files: uploads.map((u) => u.file),
      }, submission.current.id);
      setSaved(created);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Không thể tạo tin nổi bật"
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (saved || submitting || error) return <ActionOverlay
    label={error ? 'Không thể lưu tin nổi bật' : saved ? 'Đã lưu tin nổi bật' : 'Đang lưu tin nổi bật'}
    status={error ? 'error' : saved ? 'success' : 'uploading'} uploadingText="Đang lưu tin nổi bật..."
    successText="Tin nổi bật của bạn đã được lưu." errorMessage={error} onClose={error ? () => setError('') : undefined} />;

  return (
    <div
      className="fixed inset-0 z-[1220] bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Tạo tin nổi bật mới"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[440px] max-h-[86dvh] flex flex-col bg-[var(--ig-elevated-background)] text-[var(--ig-primary-text)] rounded-2xl border border-[var(--ig-border-light)] overflow-hidden shadow-2xl"
      >
        <div className="flex-shrink-0 flex items-center justify-between px-4 py-3.5 border-b border-[var(--ig-elevated-separator)]">
          <h3 className="text-ig-heading font-bold m-0">Tin nổi bật mới</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Đóng"
            className="p-1 text-[var(--ig-secondary-text)] hover:text-[var(--ig-primary-text)] cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          <div>
            <label
              htmlFor="highlight-title-input"
              className="block text-ig-meta font-semibold text-[var(--ig-secondary-text)] mb-1.5"
            >
              Tiêu đề tin nổi bật
            </label>
            <input
              id="highlight-title-input"
              type="text"
              maxLength={40}
              placeholder="Ví dụ: Đà Lạt, Coffee, Vibes..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--ig-secondary-background)] border border-[var(--ig-elevated-separator)] focus:border-[#4a5df9] text-ig-body text-[var(--ig-input-text-primary)] outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-ig-meta font-semibold text-[var(--ig-secondary-text)]">
                Tải ảnh / video lên
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-ig-meta font-semibold text-[var(--ig-borderless-button-text)] hover:text-[var(--ig-borderless-button-text-hover)] cursor-pointer"
              >
                <ImagePlus size={15} />
                <span>Chọn từ thiết bị</span>
              </button>
            </div>
            <input
              ref={fileInputRef}
              hidden
              type="file"
              multiple
              accept="image/*,video/*"
              onChange={handleFilesSelected}
            />

            {uploads.length > 0 && (
              <div className="grid grid-cols-4 gap-2 mb-3">
                {uploads.map((item) => (
                  <div
                    key={item.id}
                    className="relative aspect-[3/4] rounded-lg overflow-hidden bg-black border border-[var(--ig-border-light)]"
                  >
                    {item.mediaType === "video" ? (
                      <video
                        src={item.previewUrl}
                        muted
                        playsInline
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.previewUrl}
                        alt="Preview"
                        className="w-full h-full object-cover"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setUploads((prev) => prev.filter((x) => x.id !== item.id))
                      }
                      aria-label="Xóa ảnh đã chọn"
                      className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white grid place-items-center cursor-pointer"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <span className="block text-ig-meta font-semibold text-[var(--ig-secondary-text)] mb-2">
              Hoặc chọn từ bài viết của bạn
            </span>
            {loadingPosts ? (
              <div className="flex justify-center py-6 text-[var(--ig-secondary-text)]">
                <Loader2 className="animate-spin" size={20} />
              </div>
            ) : userMedia.length === 0 ? (
              <p className="text-ig-meta text-[var(--ig-secondary-text)] py-3">
                Chưa có ảnh/video đã đăng. Hãy chọn từ thiết bị ở trên!
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 max-h-56 overflow-y-auto pr-0.5">
                {userMedia.map((m) => {
                  const selected = selectedUrls.has(m.media);
                  return (
                    <button
                      key={m.media}
                      type="button"
                      onClick={() => toggleExisting(m.media)}
                      className={`relative aspect-[3/4] rounded-md overflow-hidden bg-black border-2 cursor-pointer ${
                        selected ? "border-[#4a5df9]" : "border-transparent"
                      }`}
                    >
                      {m.mediaType === "video" ? (
                        <video
                          src={m.media}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={getOptimizedImageUrl(m.media, undefined, 'thumb')}
                          alt={m.caption || "Media"}
                          className="w-full h-full object-cover"
                        />
                      )}
                      {m.mediaType === "video" && (
                        <Film
                          size={14}
                          className="absolute top-1.5 left-1.5 text-white drop-shadow"
                        />
                      )}
                      <span
                        className={`absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center border ${
                          selected
                            ? "bg-[#4a5df9] border-[#4a5df9] text-white"
                            : "bg-black/45 border-white/60"
                        }`}
                      >
                        {selected && <Check size={12} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {error && <p className="text-ig-meta text-[#ed4956] m-0">{error}</p>}
        </div>

        <div className="flex-shrink-0 p-4 border-t border-[var(--ig-elevated-separator)] flex justify-end gap-2 bg-[var(--ig-elevated-background)]">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#30343a] text-ig-body font-semibold text-white cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 rounded-xl bg-[#4a5df9] hover:bg-[#4150f7] text-ig-body font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <span>Xong</span>
          </button>
        </div>
      </form>
    </div>
  );
}
