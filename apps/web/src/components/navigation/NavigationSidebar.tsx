"use client";

import Image from "next/image";
import { memo, useState, useEffect, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { useNavItems } from "@/hooks/useNavItems";
import { useUnreadNotifications } from "@/hooks/useUnreadNotifications";
import { useUser } from "@/hooks/useUser";
import dynamic from "next/dynamic";
import styles from "./NavigationSidebar.module.scss";
import MoreMenu from "./MoreMenu";
import ImagelyfeLogo from "@/components/common/BrandLogo";
import { isIOSStandalonePwa } from "@/components/common/IOSDetector";
import SlidePanel from "@/components/common/SlidePanel";
import Notification from "@/components/notification/NotificationPanel";

const ActivityModal = dynamic(() => import("./ActivityModal"), { ssr: false });
const ReportProblemModal = dynamic(() => import("./ReportProblemModal"), {
  ssr: false,
});
const AccountSwitcherModal = dynamic(
  () => import("@/components/auth/AccountSwitcherModal"),
  { ssr: false },
);
const UploadPost = dynamic(
  () => import("@/components/post/PostUploadModal"),
  { ssr: false },
);
import {
  searchUsersApi,
  type SearchUserItem,
} from "@/services/UserService";
import {
  getSessionUserId,
  hasSessionHintCookie,
  isSessionAuthenticated,
  subscribeAuthSession,
} from "@/utils/authSession";

const SIDEBAR_PRIORITY = [
  "Trang chủ",
  "Tin nhắn",
  "Tìm kiếm",
  "Trang cá nhân",
  "Thông báo",
  "Tạo bài viết",
  "Reels",
  "Khám phá",
];

const getAbsolutePath = (href: string | undefined) => {
  if (!href || href === "#") return "#";
  return href.startsWith("/") ? href : `/${href}`;
};

function SiderBarComponent() {
  const pathname = usePathname();
  const [modalOriginPath, setModalOriginPath] = useState<string | null>(null);

  useEffect(() => {
    const syncModalOrigin = () => {
      const root = document.documentElement;
      if (root.classList.contains("ig-post-modal-open")) {
        setModalOriginPath(root.dataset.postModalOrigin || "/");
      } else {
        setModalOriginPath(null);
      }
    };
    syncModalOrigin();
    window.addEventListener("ig:post-modal-change", syncModalOrigin);
    return () => {
      window.removeEventListener("ig:post-modal-change", syncModalOrigin);
    };
  }, []);
  const router = useRouter();
  const { user } = useUser();
  const hasUnreadNotifications = useUnreadNotifications();

  const navRef = useRef<HTMLElement>(null);
  const searchLoadingMoreRef = useRef(false);
  const [visibleMainCount, setVisibleMainCount] = useState(8);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [activeMoreModal, setActiveMoreModal] = useState<
    "activity" | "report" | "switch" | null
  >(null);
  const [isUploadPostOpen, setIsUploadPostOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [mobileNavHidden, setMobileNavHidden] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState("");
  const [searchUsers, setSearchUsers] = useState<SearchUserItem[]>([]);
  const [searchPage, setSearchPage] = useState(1);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string>("");

  useEffect(() => {
    const sync = () => setCurrentUserId(getSessionUserId() || "");
    sync();
    return subscribeAuthSession(sync);
  }, []);

  useEffect(() => {
    if (currentUserId && isMobileViewport) router.prefetch("/explore");
  }, [currentUserId, isMobileViewport, router]);

  // Close slide panels on route change
  useEffect(() => {
    setIsSearchOpen(false);
    setIsNotificationOpen(false);
  }, [pathname]);

  // Server-backed ranked & paginated search (limit=20)
  useEffect(() => {
    if (!isSearchOpen) return;
    const controller = new AbortController();
    let cancelled = false;
    const q = searchKeyword.trim();
    const timer = setTimeout(
      () => {
        setSearchLoading(true);
        searchLoadingMoreRef.current = false;
        void searchUsersApi(q, 1, 20, controller.signal)
          .then((res) => {
            if (cancelled) return;
            setSearchUsers(res.users);
            setSearchPage(res.page);
            setSearchHasMore(res.hasMore);
          })
          .catch(() => {
            if (!cancelled && !controller.signal.aborted) {
              setSearchUsers([]);
              setSearchHasMore(false);
            }
          })
          .finally(() => {
            if (!cancelled) setSearchLoading(false);
          });
      },
      q ? 180 : 0
    );

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [isSearchOpen, searchKeyword]);

  const loadMoreSearchUsers = useCallback(async () => {
    if (searchLoading || !searchHasMore || searchLoadingMoreRef.current) return;
    searchLoadingMoreRef.current = true;
    setSearchLoadingMore(true);
    const nextPage = searchPage + 1;
    try {
      const res = await searchUsersApi(searchKeyword.trim(), nextPage, 20);
      setSearchUsers((prev) => {
        const seen = new Set(prev.map((u) => u._id));
        const merged = [...prev];
        for (const item of res.users) {
          if (!seen.has(item._id)) {
            seen.add(item._id);
            merged.push(item);
          }
        }
        return merged;
      });
      setSearchPage(res.page);
      setSearchHasMore(res.hasMore);
    } catch {
      setSearchHasMore(false);
    } finally {
      searchLoadingMoreRef.current = false;
      setSearchLoadingMore(false);
    }
  }, [searchLoading, searchHasMore, searchPage, searchKeyword]);

  // Measure sidebar height dynamically so it never renders scrollbars:
  // first shrinks icons & spacing via CSS, then folds overflow items cleanly into MoreMenu
  useEffect(() => {
    const updateCapacity = () => {
      if (typeof window === "undefined") return;
      const isMobile =
        window.innerWidth <= 768 ||
        window.matchMedia("(max-width: 768px)").matches;
      if (isMobile) {
        setVisibleMainCount(8);
        return;
      }
      const navEl = navRef.current;
      if (!navEl) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const navHeight = navEl.clientHeight;
      const slot =
        vh <= 450
          ? 31
          : vh <= 560
          ? 38
          : vw >= 2400 && vh > 900
          ? 78
          : vw >= 1680 && vh > 800
          ? 64
          : 52;
      const reservedForMore = slot + 4;
      const availableForMain = Math.max(0, navHeight - reservedForMore);
      const fitCount = Math.max(
        1,
        Math.min(8, Math.floor(availableForMain / slot))
      );
      setVisibleMainCount(fitCount);
    };

    updateCapacity();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && navRef.current) {
      observer = new ResizeObserver(updateCapacity);
      observer.observe(navRef.current);
    }
    window.addEventListener("resize", updateCapacity);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateCapacity);
    };
  }, []);

  // Collapse desktop sidebar to 72px icon-rail on Reels, Explore, Profile, Setting, Messages, and Post detail.
  // Keep sidebar matched to the page behind an open PostModal so replaceState("/post/:id") never collapses/jumps it.
  const effectivePathname =
    typeof document !== "undefined" &&
    document.documentElement.classList.contains("ig-post-modal-open")
      ? modalOriginPath || document.documentElement.dataset.postModalOrigin || pathname
      : pathname;
  const isHomeRoute = !effectivePathname || effectivePathname === "/";
  const mobileAutoHideScope: "home" | "reels" | "none" = isHomeRoute
    ? "home"
    : effectivePathname?.startsWith("/reels")
    ? "reels"
    : "none";
  const isMobileAutoHideRoute = mobileAutoHideScope !== "none";
  const isPanelOpen = isSearchOpen || isNotificationOpen;
  const collapsed =
    !isHomeRoute ||
    isPanelOpen;

  // Hide mobile bottom SiderBar on scroll down (Home & Reels mobile ONLY) matching mobile header behavior.
  // Depend on mobileAutoHideScope (NOT raw pathname) so /reels/:id replaceState URL sync never flashes the bar back on!
  useEffect(() => {
    if (!isMobileViewport || !isMobileAutoHideRoute) {
      setMobileNavHidden(false);
      return;
    }
    setMobileNavHidden(false);
    const onVisibilityChange = (event: Event) => {
      if (isIOSStandalonePwa()) {
        setMobileNavHidden(false);
        return;
      }
      const hidden = Boolean(
        (event as CustomEvent<{ hidden?: boolean }>).detail?.hidden
      );
      setMobileNavHidden(hidden);
    };
    window.addEventListener("ig:mobile-nav-visibility", onVisibilityChange);
    return () => {
      window.removeEventListener("ig:mobile-nav-visibility", onVisibilityChange);
    };
  }, [isMobileViewport, isMobileAutoHideRoute, mobileAutoHideScope]);

  const handleClosePanels = useCallback(() => {
    setIsSearchOpen(false);
    setIsNotificationOpen(false);
  }, []);

  const requireAuthOrRedirect = useCallback(() => {
    const hasLocalAuth =
      typeof window !== "undefined" &&
      (isSessionAuthenticated() || hasSessionHintCookie());
    if (!user?._id && !hasLocalAuth) {
      handleClosePanels();
      setIsMoreMenuOpen(false);
      setIsUploadPostOpen(false);
      if (typeof window !== "undefined") {
        window.location.assign("/accounts/login");
      } else {
        router.push("/accounts/login");
      }
      return false;
    }
    return true;
  }, [user?._id, handleClosePanels, router]);

  useEffect(() => {
    const checkViewport = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobileViewport(mobile);
      if (mobile) {
        setIsSearchOpen(false);
      }
    };
    checkViewport();
    window.addEventListener("resize", checkViewport, { passive: true });
    return () => window.removeEventListener("resize", checkViewport);
  }, []);

  useEffect(() => {
    const onOpenCreate = () => {
      if (!requireAuthOrRedirect()) return;
      handleClosePanels();
      setIsUploadPostOpen(true);
    };
    window.addEventListener("ig:open-create-post", onOpenCreate);
    return () => window.removeEventListener("ig:open-create-post", onOpenCreate);
  }, [requireAuthOrRedirect, handleClosePanels]);

  const handleSearchClick = useCallback(() => {
    if (!requireAuthOrRedirect()) return;
    if (typeof window !== "undefined" && window.innerWidth <= 768) {
      handleClosePanels();
      router.push("/explore");
      return;
    }
    setIsNotificationOpen(false);
    setIsSearchOpen((prev) => !prev);
  }, [requireAuthOrRedirect, handleClosePanels, router]);

  const handleNotificationClick = useCallback(() => {
    if (!requireAuthOrRedirect()) return;
    setIsSearchOpen(false);
    setIsNotificationOpen((prev) => !prev);
  }, [requireAuthOrRedirect]);

  const actionStates = useMemo(
    () => ({
      "Xem Thêm": {
        isOpen: isMoreMenuOpen,
        setIsOpen: setIsMoreMenuOpen,
        customAction: () => {
          if (!requireAuthOrRedirect()) return;
          handleClosePanels();
          setIsMoreMenuOpen((prev) => !prev);
        },
      },
      "Tạo bài viết": {
        isOpen: isUploadPostOpen,
        setIsOpen: setIsUploadPostOpen,
        customAction: () => {
          if (!requireAuthOrRedirect()) return;
          handleClosePanels();
          setIsUploadPostOpen(true);
        },
      },
      "Tìm kiếm": {
        isOpen: isSearchOpen,
        setIsOpen: setIsSearchOpen,
        customAction: handleSearchClick,
      },
      "Thông báo": {
        isOpen: isNotificationOpen,
        setIsOpen: setIsNotificationOpen,
        customAction: handleNotificationClick,
      },
    }),
    [
      isMoreMenuOpen,
      isUploadPostOpen,
      isSearchOpen,
      isNotificationOpen,
      handleSearchClick,
      handleNotificationClick,
      handleClosePanels,
      requireAuthOrRedirect,
    ]
  );

  const navItems = useNavItems(actionStates);

  const { displayedMainItems, overflowNavItems, moreItem } = useMemo(() => {
    const main = navItems.filter((item) => item.label !== "Xem Thêm");
    const more = navItems.find((item) => item.label === "Xem Thêm");
    if (visibleMainCount >= main.length) {
      return { displayedMainItems: main, overflowNavItems: [], moreItem: more };
    }
    const keepLabels = new Set(SIDEBAR_PRIORITY.slice(0, visibleMainCount));
    return {
      displayedMainItems: main.filter((item) => keepLabels.has(item.label)),
      overflowNavItems: main.filter((item) => !keepLabels.has(item.label)),
      moreItem: more,
    };
  }, [navItems, visibleMainCount]);

  if (pathname && pathname.includes("call-modal")) {
    return null;
  }

  const effectiveMobileNavHidden =
    isMobileViewport &&
    isMobileAutoHideRoute &&
    mobileNavHidden &&
    !isMoreMenuOpen &&
    !isUploadPostOpen &&
    !isSearchOpen &&
    !isNotificationOpen;

  return (
    <>
      <aside
        data-primary-nav="true"
        className={`${styles.sidebar} ${collapsed ? styles.collapsed : ""} ${
          isPanelOpen ? styles.panelOpen : ""
        } ${effectiveMobileNavHidden ? styles.mobileHidden : ""}`}
      >
        <div className={styles.logo}>
          <Link href="/" prefetch={Boolean(currentUserId)} className={styles.logoLink} aria-label="Imagelyfe">
            <span className={styles.logoExpanded}>
              <ImagelyfeLogo variant="wordmark" className={styles.wordmarkLogo} />
            </span>
            <span className={styles.logoCollapsed}>
              <ImagelyfeLogo variant="icon" iconSize={28} className={styles.miniLogo} />
            </span>
          </Link>
        </div>

        <nav ref={navRef} className={styles.nav}>
          <div className={styles.navMainGroup}>
            {displayedMainItems.map((item) => {
            const isActive =
              item.active ||
              (item.label === "Tìm kiếm" &&
                (isSearchOpen ||
                  (isMobileViewport && Boolean(pathname?.startsWith("/explore"))))) ||
              (item.label === "Thông báo" && isNotificationOpen);
            const icon =
              isActive && item.ActiveIcon ? item.ActiveIcon : item.icon;

            return item.type === "link" ? (
              <Link
                href={getAbsolutePath(item.href)}
                prefetch={Boolean(currentUserId)}
                key={item.label}
                onClick={(e) => {
                  if (getAbsolutePath(item.href) === "/accounts/login") {
                    e.preventDefault();
                    handleClosePanels();
                    window.location.assign("/accounts/login");
                    return;
                  }
                  handleClosePanels();
                  if (item.onClick) item.onClick();
                }}
                className={`${styles.navItem} ${
                  isActive ? styles.active : ""
                } ${item.className ? styles[item.className] : ""}`}
                title={collapsed ? item.label : undefined}
              >
                {item.className === "avatar" ? (
                  <>
                    <span className={styles.iconBox}>
                      {typeof item.icon === "string" ? (
                        <Image
                          key={item.icon}
                          src={item.icon}
                          alt="Avatar"
                          width={28}
                          height={28}
                          unoptimized={
                            item.icon.startsWith("data:") ||
                            item.icon.startsWith("blob:")
                          }
                          className="rounded-full object-cover"
                        />
                      ) : (
                        item.icon
                      )}
                    </span>
                    <span className={styles.navLabel}>{item.label}</span>
                  </>
                ) : (
                  <>
                    <span className={styles.iconBox}>
                    {icon}
                    {item.label === "Thông báo" &&
                      hasUnreadNotifications &&
                      !isNotificationOpen && (
                        <span
                          className={styles.notificationDot}
                          aria-label="Có thông báo mới"
                        />
                      )}
                  </span>
                    <span className={styles.navLabel}>{item.label}</span>
                  </>
                )}
              </Link>
            ) : (
              <div
                key={item.label}
                className={`${styles.navItemContainer} ${
                  item.className ? styles[item.className] : ""
                }`}
                style={{ position: "relative" }}
              >
                <button
                  type="button"
                  onClick={item.onClick}
                  className={`${styles.navItem} ${
                    isActive ? styles.active : ""
                  } ${item.className ? styles[item.className] : ""}`}
                  title={collapsed ? item.label : undefined}
                >
                  <span className={styles.iconBox}>
                    {icon}
                    {item.label === "Thông báo" &&
                      hasUnreadNotifications &&
                      !isNotificationOpen && (
                        <span
                          className={styles.notificationDot}
                          aria-label="Có thông báo mới"
                        />
                      )}
                  </span>
                  <span className={styles.navLabel}>{item.label}</span>
                </button>
              </div>
            );
          })}
          </div>

          {moreItem && (
            <div
              key={moreItem.label}
              className={`${styles.navItemContainer} ${styles.bottomItem}`}
              style={{ position: "relative" }}
            >
              <button
                type="button"
                data-more-menu-trigger="true"
                onClick={moreItem.onClick}
                className={`${styles.navItem} ${
                  isMoreMenuOpen ? styles.active : ""
                } ${moreItem.className ? styles[moreItem.className] : ""}`}
                title={collapsed ? moreItem.label : undefined}
              >
                <span className={styles.iconBox}>{moreItem.icon}</span>
                <span className={styles.navLabel}>
                  {overflowNavItems.length > 0
                    ? `${moreItem.label} (${overflowNavItems.length})`
                    : moreItem.label}
                </span>
              </button>
            </div>
          )}
        </nav>

        {isMoreMenuOpen && (
          <MoreMenu
            onClose={() => setIsMoreMenuOpen(false)}
            overflowItems={overflowNavItems}
            onOpenActivity={() => setActiveMoreModal("activity")}
            onOpenReport={() => setActiveMoreModal("report")}
            onOpenSwitchAccount={() => setActiveMoreModal("switch")}
          />
        )}
      </aside>

      <ActivityModal
        open={activeMoreModal === "activity"}
        onClose={() => setActiveMoreModal(null)}
      />
      <ReportProblemModal
        open={activeMoreModal === "report"}
        onClose={() => setActiveMoreModal(null)}
      />
      <AccountSwitcherModal
        open={activeMoreModal === "switch"}
        onClose={() => setActiveMoreModal(null)}
      />

      {isUploadPostOpen && (
        <UploadPost onClose={() => setIsUploadPostOpen(false)} />
      )}

      <SlidePanel
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        type="search"
      >
        <div className="flex flex-col h-full p-4 text-[var(--ig-primary-text)]">
          <h2 className="text-ig-title font-bold mb-4">Tìm kiếm</h2>
          <div className="relative flex items-center bg-[var(--ig-secondary-background)] border border-transparent rounded-full px-3.5 h-10 mb-4 focus-within:border-[var(--ig-input-border-secondary)]">
            <Search className="w-4 h-4 text-[var(--ig-secondary-text)] mr-2 flex-shrink-0" />
            <input
              type="text"
              placeholder="Tìm tên người dùng hoặc chính bạn..."
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              className="flex-1 bg-transparent text-[var(--ig-input-text-primary)] text-ig-body placeholder-[var(--ig-input-text-secondary)] outline-none"
            />
            {searchKeyword && (
              <button
                type="button"
                onClick={() => setSearchKeyword("")}
                className="ml-1.5 text-[var(--ig-secondary-text)] hover:text-[var(--ig-primary-text)]"
                aria-label="Xóa tìm kiếm"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div
            className="flex-1 overflow-y-auto space-y-1 pr-1"
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.scrollHeight - el.scrollTop - el.clientHeight < 160) {
                void loadMoreSearchUsers();
              }
            }}
          >
            {searchLoading && searchUsers.length === 0 ? (
              <p className="text-ig-body text-[var(--ig-secondary-text)] text-center py-8">
                Đang tải danh sách...
              </p>
            ) : searchUsers.length > 0 ? (
              <>
                {searchUsers.map((u) => {
                  const isSelf =
                    u.isSelf || (currentUserId && u._id === currentUserId);
                  return (
                    <div
                      key={u._id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-[var(--ig-hover-overlay)] transition-colors cursor-pointer"
                      onClick={() => {
                        setIsSearchOpen(false);
                        router.push(`/${u.username}`);
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-[var(--ig-secondary-background)] flex-shrink-0">
                          {u.profilePicture ? (
                            <Image
                              src={u.profilePicture}
                              alt={u.username}
                              width={40}
                              height={40}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-ig-body font-semibold text-[var(--ig-primary-text)]">
                              {u.username.charAt(0).toUpperCase()}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-ig-body font-semibold text-[var(--ig-primary-text)] truncate flex items-center gap-1">
                            <span className="truncate">{u.username}</span>
                            {u.checkMark && (
                              <svg
                                aria-label="Đã xác minh"
                                fill="#0095F6"
                                height="12"
                                role="img"
                                viewBox="0 0 40 40"
                                width="12"
                                className="flex-shrink-0"
                              >
                                <title>Đã xác minh</title>
                                <path
                                  d="M19.998 3.094 14.638 0l-2.972 5.15H5.432v6.354L0 14.64 3.094 20 0 25.359l5.432 3.137v5.905h5.975L14.638 40l5.36-3.094L25.358 40l3.232-5.6h6.162v-6.01L40 25.359 36.905 20 40 14.641l-5.248-3.03v-6.46h-6.419L25.358 0l-5.36 3.094Zm7.415 11.225 2.254 2.287-11.43 11.5-6.835-6.93 2.244-2.258 4.587 4.581 9.18-9.18Z"
                                  fillRule="evenodd"
                                />
                              </svg>
                            )}
                            {isSelf && (
                              <span className="ml-1 text-ig-meta font-normal text-[var(--ig-borderless-button-text)] flex-shrink-0">
                                (Bạn)
                              </span>
                            )}
                          </p>
                          <p className="text-ig-meta text-[var(--ig-secondary-text)] truncate">
                            {u.fullName || u.username}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsSearchOpen(false);
                          router.push(`/messages?id=${u._id}`);
                        }}
                        className="text-ig-meta font-medium px-2.5 py-1.5 rounded-lg bg-[var(--ig-secondary-button-background)] hover:bg-[var(--ig-secondary-button-hover)] text-[var(--ig-secondary-button-text)] flex-shrink-0"
                      >
                        Nhắn tin
                      </button>
                    </div>
                  );
                })}
                {searchLoadingMore && (
                  <p className="text-ig-meta text-[var(--ig-secondary-text)] text-center py-3">
                    Đang tải thêm...
                  </p>
                )}
              </>
            ) : (
              <p className="text-ig-body text-[var(--ig-secondary-text)] text-center py-8">
                Không tìm thấy người dùng phù hợp
              </p>
            )}
          </div>
        </div>
      </SlidePanel>

      <SlidePanel
        isOpen={isNotificationOpen}
        onClose={() => setIsNotificationOpen(false)}
        type="notification"
      >
        <Notification onClose={() => setIsNotificationOpen(false)} />
      </SlidePanel>
    </>
  );
}

export default memo(SiderBarComponent);
