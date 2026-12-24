import type { Metadata } from "next";
import Setting from "@/components/setting/SettingsView";
import { createPageMetadata } from "@/libs/Seo";

export const metadata: Metadata = createPageMetadata({
  title: "Cài đặt tài khoản",
  description:
    "Quản lý trang cá nhân, ảnh đại diện, bảo mật và tùy chọn tài khoản trên ImageLyfe.",
  path: "/setting",
  noIndex: true,
});

export default function SettingPage() {
  return (
    <>
      <Setting />
    </>
  );
}
