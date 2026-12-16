"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Grid3X3, Bookmark, ContactRound } from "lucide-react";
import styles from "./ProfileTabs.module.scss";
import { User } from "@/types/User";
import TabPosts from "./TabPosts";
import TabSaved from "./TabSaved";
import TabTagged from "./TabTagged";

const tabs = [
  { id: "posts", label: "Bài viết", Icon: Grid3X3 },
  { id: "saved", label: "Đã lưu", Icon: Bookmark },
  { id: "tagged", label: "Được gắn thẻ", Icon: ContactRound },
];

function normalizeTab(raw: string | null): string {
  if (raw === "saved" || raw === "tagged" || raw === "posts") return raw;
  return "posts";
}

export default function TabProfile({ user }: { user: User }) {
  const searchParams = useSearchParams();
  const urlTab = searchParams?.get("tab") ?? null;
  const [activeTab, setActiveTab] = useState<string>(() => normalizeTab(urlTab));
  const tabContainerRef = useRef<HTMLDivElement | null>(null);
  const manualTabChangeRef = useRef(false);

  useEffect(() => {
    if (urlTab) {
      setActiveTab(normalizeTab(urlTab));
    }
  }, [urlTab]);

  const handleSelectTab = (nextTabId: string) => {
    const normalized = normalizeTab(nextTabId);
    manualTabChangeRef.current = true;
    setActiveTab(normalized);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", normalized);
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
  };

  // Smoothly scroll to the tab bar when arriving directly at ?tab=saved or ?tab=tagged
  // and the tab section is below or outside the current viewport.
  useEffect(() => {
    if (manualTabChangeRef.current) {
      manualTabChangeRef.current = false;
      return;
    }
    if (urlTab !== "saved" && urlTab !== "tagged") return;
    if (typeof window === "undefined") return;

    const scrollIfNeeded = () => {
      const el = tabContainerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const isComfortablyVisible =
        rect.top >= 0 && rect.top <= window.innerHeight * 0.6;
      if (!isComfortablyVisible) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };

    const rafId = window.requestAnimationFrame(scrollIfNeeded);
    // Re-check once after profile header / DiscoverPeople finishes initial layout
    const timerId = window.setTimeout(scrollIfNeeded, 320);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [urlTab, user?._id]);

  return (
    <>
      <div ref={tabContainerRef} className={styles.tabContainer}>
        <div
          className={styles.tabs}
          role="tablist"
          aria-label="Nội dung trang cá nhân"
        >
          {tabs.map(({ id, label, Icon }, index) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`profile-tab-${id}`}
              aria-label={label}
              title={label}
              aria-selected={activeTab === id}
              aria-controls="profile-panel"
              tabIndex={activeTab === id ? 0 : -1}
              className={`${styles.tab} ${activeTab === id ? styles.activeTab : ""}`}
              onClick={() => handleSelectTab(id)}
              onKeyDown={(event) => {
                const next =
                  event.key === "ArrowRight"
                    ? (index + 1) % tabs.length
                    : event.key === "ArrowLeft"
                    ? (index + tabs.length - 1) % tabs.length
                    : event.key === "Home"
                    ? 0
                    : event.key === "End"
                    ? tabs.length - 1
                    : -1;
                if (next < 0) return;
                event.preventDefault();
                handleSelectTab(tabs[next].id);
                document.getElementById(`profile-tab-${tabs[next].id}`)?.focus();
              }}
            >
              <Icon size={26} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
      <div
        role="tabpanel"
        id="profile-panel"
        aria-labelledby={`profile-tab-${activeTab}`}
      >
        {activeTab === "posts" && <TabPosts user={user} />}
        {activeTab === "saved" && <TabSaved />}
        {activeTab === "tagged" && <TabTagged user={user} />}
      </div>
    </>
  );
}
