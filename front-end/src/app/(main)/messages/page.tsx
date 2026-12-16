import MessengerClientWrapper from "@/components/messenger/MessengerClientWrapper";
import type { Metadata } from "next";
import { createPageMetadata } from "@/libs/Seo";

export const metadata: Metadata = createPageMetadata({
  title: "Hộp thư • Chat",
  description:
    "Trò chuyện trực tiếp, chia sẻ ảnh, video, Ghi chú và gọi video cùng bạn bè trên ImageLyfe.",
  path: "/messages",
  noIndex: true,
});

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string | string[]; groupId?: string | string[] }>;
}) {
  const params = await searchParams;
  const initialUserId = typeof params.id === "string" ? params.id : null;
  const initialGroupId =
    typeof params.groupId === "string" ? params.groupId : null;

  return (
    <div>
      <MessengerClientWrapper
        initialUserId={initialUserId}
        initialGroupId={initialGroupId}
      />
    </div>
  );
}
