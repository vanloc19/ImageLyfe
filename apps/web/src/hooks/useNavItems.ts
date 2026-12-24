"use client";

import React, { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import {
  DirectActiveIcon,
  DirectIcon,
  HeartActiveIcon,
  HeartIcon,
  HomeActiveIcon,
  HomeIcon,
  MenuIcon,
  ReelsActiveIcon,
  ReelsIcon,
} from "@/components/common/ReferenceIcons";
import {
  getCachedUserAvatar,
  getSessionUsername,
  hasSessionHintCookie,
  isSessionAuthenticated,
  subscribeAuthSession,
} from "@/utils/authSession";
import { useUser } from "./useUser";

interface ActionStates {
  [label: string]: {
    isOpen: boolean;
    setIsOpen: (open: boolean) => void;
    customAction?: () => void;
  };
}

export interface NavItem {
  label: string;
  icon: React.ReactNode;
  ActiveIcon?: React.ReactNode;
  href?: string;
  type: string;
  className?: string;
  active?: boolean;
  onClick?: () => void;
}

const el = React.createElement;

// Hoisted static icon constants - never re-created or replaced by skeletons on reload
const HOME_ICON = el(HomeIcon);
const HOME_ACTIVE_ICON = el(HomeActiveIcon);

const SEARCH_ICON = el(
  "svg",
  {
    "aria-label": "Tìm kiếm",
    fill: "currentColor",
    height: "24",
    role: "img",
    viewBox: "0 0 24 24",
    width: "24",
  },
  el("title", null, "Tìm kiếm"),
  el("path", {
    d: "M19 10.5A8.5 8.5 0 1 1 10.5 2a8.5 8.5 0 0 1 8.5 8.5Z",
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    strokeWidth: "2",
  }),
  el("line", {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    strokeWidth: "2",
    x1: "16.511",
    x2: "22",
    y1: "16.511",
    y2: "22",
  }),
);

const SEARCH_ACTIVE_ICON = el(
  "svg",
  {
    "aria-label": "Tìm kiếm",
    fill: "currentColor",
    height: "24",
    role: "img",
    viewBox: "0 0 24 24",
    width: "24",
  },
  el("title", null, "Tìm kiếm"),
  el("path", {
    d: "M18.5 10.5a8 8 0 1 1-8-8 8 8 0 0 1 8 8Z",
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    strokeWidth: "3",
  }),
  el("line", {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    strokeWidth: "3",
    x1: "16.511",
    x2: "21.643",
    y1: "16.511",
    y2: "21.643",
  }),
);

const EXPLORE_ICON = el(
  "svg",
  {
    "aria-label": "Khám phá",
    fill: "currentColor",
    height: "24",
    role: "img",
    viewBox: "0 0 24 24",
    width: "24",
  },
  el("title", null, "Khám phá"),
  el("polygon", {
    fill: "none",
    points: "13.941 13.953 7.581 16.424 10.06 10.056 16.42 7.585 13.941 13.953",
    stroke: "currentColor",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    strokeWidth: "2",
  }),
  el("polygon", {
    fillRule: "evenodd",
    points: "10.06 10.056 13.949 13.945 7.581 16.424 10.06 10.056",
  }),
  el("circle", {
    cx: "12.001",
    cy: "12.005",
    fill: "none",
    r: "10.5",
    stroke: "currentColor",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    strokeWidth: "2",
  }),
);

const EXPLORE_ACTIVE_ICON = el(
  "svg",
  {
    "aria-label": "Khám phá",
    fill: "currentColor",
    height: "24",
    role: "img",
    viewBox: "0 0 24 24",
    width: "24",
  },
  el("title", null, "Khám phá"),
  el("path", {
    d: "m13.173 13.164 1.491-3.829-3.83 1.49ZM12.001.5a11.5 11.5 0 1 0 11.5 11.5A11.513 11.513 0 0 0 12.001.5Zm5.35 7.443-2.478 6.369a1 1 0 0 1-.57.569l-6.36 2.47a1 1 0 0 1-1.294-1.294l2.48-6.369a1 1 0 0 1 .57-.569l6.359-2.47a1 1 0 0 1 1.294 1.294Z",
  }),
);

const REELS_ICON = el(ReelsIcon);
const REELS_ACTIVE_ICON = el(ReelsActiveIcon);

const CREATE_ICON = el(
  "svg",
  {
    "aria-label": "Bài viết mới",
    fill: "currentColor",
    height: "24",
    role: "img",
    viewBox: "0 0 24 24",
    width: "24",
  },
  el("title", null, "Bài viết mới"),
  el("path", {
    d: "M2 12v3.45c0 2.849.698 4.005 1.606 4.944.94.909 2.098 1.608 4.946 1.608h6.896c2.848 0 4.006-.7 4.946-1.608C21.302 19.455 22 18.3 22 15.45V8.552c0-2.849-.698-4.006-1.606-4.945C19.454 2.7 18.296 2 15.448 2H8.552c-2.848 0-4.006.699-4.946 1.607C2.698 4.547 2 5.703 2 8.552Z",
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    strokeWidth: "2",
  }),
  el("line", {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    strokeWidth: "2",
    x1: "6.545",
    x2: "17.455",
    y1: "12.001",
    y2: "12.001",
  }),
  el("line", {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    strokeWidth: "2",
    x1: "12.003",
    x2: "12.003",
    y1: "6.545",
    y2: "17.455",
  }),
);

const DEFAULT_USER_AVATAR_ICON = el(
  "div",
  {
    style: {
      width: 28,
      height: 28,
      borderRadius: "50%",
      backgroundColor: "#25292e",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
    },
  },
  el(
    "svg",
    {
      width: "16",
      height: "16",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "#a8a8a8",
      strokeWidth: "2",
      strokeLinecap: "round",
      strokeLinejoin: "round",
    },
    el("path", { d: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" }),
    el("circle", { cx: "12", cy: "7", r: "4" }),
  ),
);

const MESSENGER_ICON = el(DirectIcon);
const MESSENGER_ACTIVE_ICON = el(DirectActiveIcon);
const HEART_ICON = el(HeartIcon);
const HEART_ACTIVE_ICON = el(HeartActiveIcon);
const MENU_ICON = el(MenuIcon);

export const useNavItems = (actionStates: ActionStates = {}): NavItem[] => {
  const pathname = usePathname();
  const [activeItem, setActiveItem] = useState<number | null>(null);
  const [localAuth, setLocalAuth] = useState<{
    username: string | null;
    loggedIn: boolean;
    avatar: string | null;
  }>({
    username: null,
    loggedIn: false,
    avatar: null,
  });
  const { user } = useUser();

  useEffect(() => {
    setActiveItem(null);
  }, [pathname]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => {
      setLocalAuth({
        username: getSessionUsername(),
        loggedIn: isSessionAuthenticated() || hasSessionHintCookie(),
        avatar: getCachedUserAvatar(),
      });
    };
    sync();
    return subscribeAuthSession(sync);
  }, [user?._id, user?.username, pathname]);

  const username = user?.username || localAuth.username;
  const isLoggedIn = Boolean(user?._id || localAuth.loggedIn);

  return useMemo(() => {
    const profileHref =
      isLoggedIn && username ? `/${username}` : "/accounts/login";
    const guardedHref = (target: string) =>
      isLoggedIn ? target : "/accounts/login";
    const resolvedAvatar =
      user?.profilePicture || (isLoggedIn ? localAuth.avatar : null);

    const baseItems = [
      {
        label: "Trang chủ",
        icon: HOME_ICON,
        ActiveIcon: HOME_ACTIVE_ICON,
        href: guardedHref("/"),
        type: "link",
        className: "item1",
      },
      {
        label: "Tìm kiếm",
        icon: SEARCH_ICON,
        ActiveIcon: SEARCH_ACTIVE_ICON,
        type: "action",
        className: "item5",
      },
      {
        label: "Khám phá",
        icon: EXPLORE_ICON,
        ActiveIcon: EXPLORE_ACTIVE_ICON,
        href: guardedHref("/explore"),
        type: "link",
        className: "item2",
      },
      {
        label: "Reels",
        icon: REELS_ICON,
        ActiveIcon: REELS_ACTIVE_ICON,
        href: guardedHref("/reels"),
        type: "link",
        className: "item3",
      },
      {
        label: "Tin nhắn",
        icon: MESSENGER_ICON,
        ActiveIcon: MESSENGER_ACTIVE_ICON,
        href: guardedHref("/messages"),
        type: "link",
        className: "item4",
      },
      {
        label: "Thông báo",
        icon: HEART_ICON,
        ActiveIcon: HEART_ACTIVE_ICON,
        type: "action",
        className: "item6",
      },
      {
        label: "Tạo bài viết",
        icon: CREATE_ICON,
        ActiveIcon: CREATE_ICON,
        type: "action",
        className: "item7",
      },
      {
        label: "Trang cá nhân",
        icon: resolvedAvatar || DEFAULT_USER_AVATAR_ICON,
        ActiveIcon: resolvedAvatar || DEFAULT_USER_AVATAR_ICON,
        href: profileHref,
        type: "link",
        className: "avatar",
      },
      {
        label: "Xem Thêm",
        icon: MENU_ICON,
        ActiveIcon: MENU_ICON,
        type: "action",
        className: "item8",
      },
    ];

    return baseItems.map((item, index) => {
      const isAction = item.type === "action";
      let active = false;

      if (activeItem !== null) {
        active = index === activeItem;
      } else if (item.label === "Trang cá nhân" && username) {
        active = pathname === `/${username}`;
      } else if (item.href) {
        active =
          item.href === "/"
            ? pathname === "/"
            : (pathname?.startsWith(item.href) ?? false);
      }

      let onClick: (() => void) | undefined;

      if (isAction) {
        onClick = () => {
          setActiveItem(index);
          const state = actionStates[item.label];
          if (state) {
            if (state.customAction) {
              state.customAction();
            } else {
              state.setIsOpen(!state.isOpen);
            }
          }
        };
      } else if (item.href) {
        onClick = () => {
          setActiveItem(null);
        };
      }

      return {
        ...item,
        active,
        onClick,
      };
    });
  }, [
    pathname,
    activeItem,
    user?.profilePicture,
    localAuth.avatar,
    username,
    isLoggedIn,
    actionStates,
  ]);
};
