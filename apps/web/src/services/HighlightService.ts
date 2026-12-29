"use client";

import { invalidateSWR } from "@/utils/fastCache";
import { apiFetch, getApiBaseUrl, getUploadApiBaseUrl } from "@/utils/authSession";

const getBaseUrl = () => `${getApiBaseUrl()}/highlights`;

export type HighlightItem = {
  _id?: string;
  media: string;
  mediaType: "image" | "video";
  posterUrl?: string;
  caption?: string;
  createdAt?: string;
};

export type Highlight = {
  _id: string;
  owner: string;
  title: string;
  coverUrl: string;
  items: HighlightItem[];
  isVirtual?: boolean;
  createdAt?: string;
};

function buildJsonHeaders(isFormData = false): Record<string, string> {
  return isFormData ? {} : { "Content-Type": "application/json" };
}

export async function getUserHighlights(
  identifier: string
): Promise<Highlight[]> {
  if (!identifier) return [];
  const res = await apiFetch(
    `${getBaseUrl()}/user/${encodeURIComponent(identifier)}`,
    {
      headers: buildJsonHeaders(),
      cache: "no-store",
    }
  );
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data?.highlights) ? data.highlights : [];
}

export async function createHighlight(payload: {
  title: string;
  items?: HighlightItem[];
  files?: File[];
  coverUrl?: string;
}, requestId = crypto.randomUUID() as string): Promise<Highlight> {
  const {enqueue,legacy} = await import('@/upload/engine');
  if (!legacy) {
    const {files=[],...data}=payload;
    const result=await enqueue({id:requestId,purpose:'highlight',files,data}) as {highlight:Highlight};
    return result.highlight;
  }
  const hasFiles = Array.isArray(payload.files) && payload.files.length > 0;
  let body: BodyInit;

  if (hasFiles) {
    const fd = new FormData();
    fd.set("title", payload.title);
    if (payload.coverUrl) fd.set("coverUrl", payload.coverUrl);
    if (payload.items && payload.items.length > 0) {
      fd.set("items", JSON.stringify(payload.items));
    }
    for (const file of payload.files!) {
      fd.append("files", file);
    }
    body = fd;
  } else {
    body = JSON.stringify({
      title: payload.title,
      coverUrl: payload.coverUrl || "",
      items: payload.items || [],
    });
  }

  const res = await apiFetch(`${getUploadApiBaseUrl()}/highlights`, {
    method: "POST",
    headers: buildJsonHeaders(hasFiles),
    body,
  });
  const data = await res.json();
  if (!res.ok || !data?.highlight) {
    throw new Error(data?.message || "Không thể tạo tin nổi bật");
  }
  invalidateSWR("profileHighlights:");
  return data.highlight;
}

export async function updateHighlight(
  id: string,
  payload: {
    title?: string;
    addItems?: HighlightItem[];
    files?: File[];
    removeItemIds?: string[];
    coverUrl?: string;
  }
): Promise<{ highlight?: Highlight; deleted?: boolean }> {
  const {enqueue,legacy} = await import('@/upload/engine');
  if (!legacy) {
    const {files=[],...data}=payload;
    return await enqueue({id:crypto.randomUUID(),purpose:'highlight',files,data:{...data,highlightId:id}}) as {highlight?:Highlight;deleted?:boolean};
  }
  const hasFiles = Array.isArray(payload.files) && payload.files.length > 0;
  let body: BodyInit;

  if (hasFiles) {
    const fd = new FormData();
    if (payload.title !== undefined) fd.set("title", payload.title);
    if (payload.coverUrl !== undefined) fd.set("coverUrl", payload.coverUrl);
    if (payload.addItems?.length) {
      fd.set("addItems", JSON.stringify(payload.addItems));
    }
    for (const file of payload.files!) {
      fd.append("files", file);
    }
    body = fd;
  } else {
    body = JSON.stringify(payload);
  }

  const res = await apiFetch(`${getUploadApiBaseUrl()}/highlights/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: buildJsonHeaders(hasFiles),
    body,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.message || "Không thể cập nhật tin nổi bật");
  }
  invalidateSWR("profileHighlights:");
  return data;
}

export async function deleteHighlight(id: string): Promise<void> {
  const res = await apiFetch(`${getBaseUrl()}/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: buildJsonHeaders(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.message || "Không thể xóa tin nổi bật");
  }
  invalidateSWR("profileHighlights:");
}
