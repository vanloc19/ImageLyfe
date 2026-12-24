import type { Metadata } from "next";
import { SITE_NAME, createPageMetadata } from "@/libs/Seo";

export const metadata: Metadata = createPageMetadata({
  title: "Story 24h",
  description: `Xem Story 24 giờ từ bạn bè và cộng đồng trên ${SITE_NAME}.`,
  path: "/story",
  noIndex: true,
  follow: true,
});

export default function StoryDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
