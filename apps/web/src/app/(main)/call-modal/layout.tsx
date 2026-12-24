import type { Metadata } from "next";
import { SITE_NAME, createPageMetadata } from "@/libs/Seo";

export const metadata: Metadata = createPageMetadata({
  title: "Cuộc gọi trực tuyến",
  description: `Phòng gọi thoại và video trực tuyến trên ${SITE_NAME}.`,
  path: "/call-modal",
  noIndex: true,
  follow: false,
});

export default function CallModalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
