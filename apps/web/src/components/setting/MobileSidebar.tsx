"use client";

import React from "react";
import { Settings, X } from "lucide-react";

export type TabType = {
  id: string;
  label: string;
  icon?: React.ReactNode;
};

export type MobileSidebarProps = {
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  activeTab: string;
  setActiveTab: (tabId: string) => void;
  tabs: TabType[];
};

export default function MobileSidebar({
  mobileMenuOpen,
  setMobileMenuOpen,
  activeTab,
  setActiveTab,
  tabs,
}: MobileSidebarProps) {
  return (
    <div
      className={`fixed inset-0 z-50 transition-transform duration-200 bg-[var(--ig-primary-background)] md:hidden ${
        mobileMenuOpen ? "translate-x-0" : "-translate-x-full pointer-events-none"
      }`}
    >
      <div className="flex items-center justify-between px-4 h-[52px] border-b border-[var(--ig-separator)]">
        <div className="flex items-center space-x-2">
          <Settings size={20} className="text-[var(--ig-primary-text)]" />
          <h1 className="text-ig-title font-bold text-[var(--ig-primary-text)]">Cài đặt</h1>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="text-[var(--ig-primary-text)] p-1"
          aria-label="Đóng menu cài đặt"
        >
          <X size={22} />
        </button>
      </div>

      <div className="p-3 space-y-1 overflow-y-auto h-[calc(100dvh-52px)]">
        {tabs.map((tab) => {
          const isDanger = tab.id === "logout";
          const isActive = activeTab === tab.id && !isDanger;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-left text-ig-body transition-colors ${
                isActive
                  ? "bg-[var(--ig-secondary-background)] text-[var(--ig-primary-text)] font-semibold"
                  : isDanger
                  ? "text-[#ed4956] hover:bg-[#ed4956]/10 font-medium"
                  : "text-[var(--ig-primary-text)] hover:bg-[var(--ig-hover-subtle)]"
              }`}
            >
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
