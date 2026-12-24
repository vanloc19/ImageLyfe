"use client";

import { apiFetch, getApiBaseUrl } from "@/utils/authSession";

const getBaseUrl = () => `${getApiBaseUrl()}/messenger/notes`;

export type NoteAudience = "mutual" | "close_friends" | "everyone";

export interface NoteAuthor {
  _id: string;
  username: string;
  fullName?: string;
  profilePicture?: string;
  checkMark?: boolean;
}

export interface NoteItem {
  _id: string;
  content: string;
  audience: NoteAudience;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  author: NoteAuthor;
}

export async function getNotes(): Promise<{
  ownNote: NoteItem | null;
  notes: NoteItem[];
}> {
  const res = await apiFetch(getBaseUrl(), {
    method: "GET",
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error("Không thể tải ghi chú");
  return res.json();
}

export async function upsertNote(
  content: string,
  audience: NoteAudience = "mutual"
): Promise<{ note: NoteItem }> {
  const res = await apiFetch(getBaseUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content, audience }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Không thể chia sẻ ghi chú");
  return data;
}

export async function deleteOwnNote(): Promise<{ ok: boolean }> {
  const res = await apiFetch(getBaseUrl(), {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error("Không thể xóa ghi chú");
  return res.json();
}
