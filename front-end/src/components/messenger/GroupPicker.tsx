"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { X, Check } from "lucide-react";
import type { GroupMember } from "@/services/GroupService";
import { searchMessenger } from "@/services/MessengerService";
import styles from "./GroupConversation.module.scss";
import GroupAvatar from "./GroupAvatar";

type Props = {
  users: GroupMember[];
  excluded?: string[];
  title?: string;
  create?: boolean;
  mode?: "new" | "group";
  preview?: boolean;
  onClose: () => void;
  onSelectSingleUser?: (user: GroupMember) => void;
  onSubmit: (ids: string[], name: string) => Promise<void>;
};

export default function GroupPicker({
  users,
  excluded = [],
  title = "Tin nhắn mới",
  create = false,
  mode = "group",
  preview = false,
  onClose,
  onSelectSingleUser,
  onSubmit,
}: Props) {
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const [remoteUsers, setRemoteUsers] = useState<GroupMember[]>([]);
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  const requestClose = () => {
    if (busy || closing) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (preview || reducedMotion) {
      onClose();
      return;
    }
    setClosing(true);
    closeTimerRef.current = setTimeout(() => {
      onClose();
    }, 130);
  };

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    searchInputRef.current?.focus();
    return () => previous?.focus();
  }, []);

  // Server-backed search when typing so all accounts can be found
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setRemoteUsers([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchMessenger(q)
        .then((res) => {
          if (cancelled) return;
          setRemoteUsers(
            (res.users || []).map((u) => ({
              _id: u._id,
              username: u.username,
              fullName: u.fullName || "",
              profilePicture: u.profilePicture || "",
              isOnline: u.isOnline,
              lastActive: u.lastActive,
              lastOnline: u.lastOnline,
            }))
          );
        })
        .catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const allCandidates = useMemo(() => {
    const map = new Map<string, GroupMember>();
    for (const u of users) {
      if (!excluded.includes(u._id)) map.set(u._id, u);
    }
    for (const u of remoteUsers) {
      if (!excluded.includes(u._id)) {
        map.set(u._id, { ...(map.get(u._id) || {}), ...u });
      }
    }
    return [...map.values()];
  }, [users, remoteUsers, excluded]);

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allCandidates;
    return allCandidates.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        (u.fullName || "").toLowerCase().includes(q)
    );
  }, [allCandidates, query]);

  const selectedUsers = useMemo(
    () =>
      ids
        .map((id) => allCandidates.find((u) => u._id === id))
        .filter((u): u is GroupMember => Boolean(u)),
    [ids, allCandidates]
  );

  const toggleUser = (id: string) => {
    setIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    );
    setQuery("");
    searchInputRef.current?.focus();
  };

  const isSingleDirect =
    create && mode === "new" && ids.length === 1 && Boolean(onSelectSingleUser);

  const showGroupNameField =
    create && (ids.length >= 2 || (mode === "group" && ids.length >= 1));

  const buildFallbackGroupName = () => {
    const names = selectedUsers.map((u) => u.fullName?.trim() || u.username);
    if (names.length <= 3) return names.join(", ");
    return `${names.slice(0, 3).join(", ")} +${names.length - 3}`;
  };

  const canSubmit = !busy && ids.length > 0;

  const submit = async () => {
    if (!canSubmit) return;
    if (isSingleDirect && selectedUsers[0] && onSelectSingleUser) {
      onSelectSingleUser(selectedUsers[0]);
      onClose();
      return;
    }
    const finalName = create ? name.trim() || buildFallbackGroupName() : "";
    setBusy(true);
    setError("");
    try {
      await onSubmit(ids, finalName);
      onClose();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Không thể xử lý yêu cầu hội thoại."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={
        preview
          ? `${styles.pickerPanel} ${styles.previewPicker}`
          : `${styles.overlay} ${closing ? styles.overlayClosing : ""}`
      }
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) requestClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`${styles.picker} ${closing ? styles.pickerClosing : ""}`}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !busy) requestClose();
          if (e.key !== "Tab") return;
          const nodes = dialog.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input"
          );
          if (!nodes?.length) return;
          if (e.shiftKey && document.activeElement === nodes[0]) {
            e.preventDefault();
            nodes[nodes.length - 1].focus();
          } else if (
            !e.shiftKey &&
            document.activeElement === nodes[nodes.length - 1]
          ) {
            e.preventDefault();
            nodes[0].focus();
          }
        }}
      >
        <header className={styles.pickerHeader}>
          <h2>{title}</h2>
          <button
            type="button"
            aria-label="Đóng"
            onClick={requestClose}
            disabled={busy}
          >
            <X size={24} />
          </button>
        </header>

        <div className={styles.toBar}>
          <span>Tới:</span>
          <div className={styles.chipsWrap}>
            {selectedUsers.map((u) => (
              <span key={u._id} className={styles.recipientChip}>
                <span>{u.fullName?.trim() || u.username}</span>
                <button
                  type="button"
                  aria-label={`Bỏ chọn ${u.username}`}
                  onClick={() => toggleUser(u._id)}
                >
                  <X size={14} />
                </button>
              </span>
            ))}
            <input
              ref={searchInputRef}
              aria-label="Tìm kiếm người nhận"
              placeholder="Tìm kiếm..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Backspace" && !query && ids.length > 0) {
                  setIds((prev) => prev.slice(0, -1));
                }
              }}
            />
          </div>
        </div>

        {showGroupNameField && (
          <label className={styles.groupNameRow}>
            <span>Tên nhóm:</span>
            <input
              aria-label="Tên nhóm"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Đặt tên nhóm (tùy chọn)..."
            />
          </label>
        )}

        <div className={styles.people}>
          {filteredUsers.length > 0 ? (
            filteredUsers.map((u) => {
              const selected = ids.includes(u._id);
              const displayName = u.fullName?.trim() || u.username;
              return (
                <button
                  type="button"
                  key={u._id}
                  aria-pressed={selected}
                  className={styles.personRow}
                  onClick={() => toggleUser(u._id)}
                >
                  <GroupAvatar members={[u]} size={44} />
                  <span className={styles.personInfo}>
                    <strong>{displayName}</strong>
                    <span>{u.username}</span>
                  </span>
                  <span
                    className={`${styles.radioCircle} ${
                      selected ? styles.radioCircleSelected : ""
                    }`}
                  >
                    {selected && <Check size={15} strokeWidth={2.75} />}
                  </span>
                </button>
              );
            })
          ) : (
            <p className={styles.pickerEmpty}>Không tìm thấy tài khoản nào.</p>
          )}
        </div>

        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}

        <div className={styles.pickerFooter}>
          <button
            type="button"
            className={styles.primary}
            disabled={!canSubmit}
            onClick={() => {
              void submit();
            }}
          >
            {busy
              ? "Đang xử lý..."
              : create
              ? "Trò chuyện"
              : `Thêm vào nhóm${ids.length ? ` (${ids.length})` : ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}
