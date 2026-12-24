import React from "react";
import {
  UserCircle,
  Bell,
  Lock,
  Shield,
  Moon,
  Globe,
  HelpCircle,
  Info,
  LogOut,
} from "lucide-react";

export interface SettingTab {
  id: string;
  label: string;
  group: "use" | "audience" | "app" | "support" | "logout";
  icon: React.ReactNode;
  keywords?: string;
}

export const tabs: SettingTab[] = [
  {
    id: "account",
    label: "Chỉnh sửa trang cá nhân",
    group: "use",
    icon: <UserCircle size={22} strokeWidth={1.8} />,
    keywords: "anh dai dien tieu su ho ten trang web gioi tinh profile bio",
  },
  {
    id: "notifications",
    label: "Thông báo",
    group: "use",
    icon: <Bell size={22} strokeWidth={1.8} />,
    keywords: "thong bao thich binh luan theo doi tin nhan",
  },
  {
    id: "privacy",
    label: "Quyền riêng tư tài khoản",
    group: "audience",
    icon: <Lock size={22} strokeWidth={1.8} />,
    keywords: "rieng tu cong khai trang thai hoat dong private",
  },
  {
    id: "security",
    label: "Bảo mật & Thông tin cá nhân",
    group: "audience",
    icon: <Shield size={22} strokeWidth={1.8} />,
    keywords: "mat khau doi mat khau email so dien thoai bao mat password",
  },
  {
    id: "appearance",
    label: "Giao diện",
    group: "app",
    icon: <Moon size={22} strokeWidth={1.8} />,
    keywords: "giao dien che do sang toi thiet bi theme dark light mode",
  },
  {
    id: "language",
    label: "Ngôn ngữ",
    group: "app",
    icon: <Globe size={22} strokeWidth={1.8} />,
    keywords: "ngon ngu tieng viet english language",
  },
  {
    id: "help",
    label: "Trợ giúp",
    group: "support",
    icon: <HelpCircle size={22} strokeWidth={1.8} />,
    keywords: "tro giup ho tro cau hoi thuong gap faq",
  },
  {
    id: "about",
    label: "Giới thiệu",
    group: "support",
    icon: <Info size={22} strokeWidth={1.8} />,
    keywords: "gioi thieu phien ban thong tin tai khoan",
  },
  {
    id: "logout",
    label: "Đăng xuất",
    group: "logout",
    icon: <LogOut size={22} strokeWidth={1.8} />,
    keywords: "dang xuat thoat tai khoan logout",
  },
];
