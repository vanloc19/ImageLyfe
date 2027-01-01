// components/ClientProviders/index.tsx
"use client";

import { Provider } from "react-redux";
import { store } from "@/store";
import GlobalProvider from "./GlobalContext";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import LoadingBar from "@/components/common/LoadingBar";
import IOSDetector from "@/components/common/IOSDetector";
import VideoDebugPanel from "@/components/common/VideoDebugPanel";
import { StoryProvider } from "./StoryContext";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useUser } from "@/hooks/useUser";
import { initGlobalMediaAudioUnlock } from "@/utils/iosVideoPool";
import { scheduleAppBootWarmup } from "@/utils/profilePrefetch";
import { getSessionUserId, subscribeAuthSession } from "@/utils/authSession";
import CallProvider from "@/components/call/CallProvider";
import InboxSync from '@/components/messenger/InboxSync';
import { mountUploads } from '@/upload/engine';
import UploadFeedback from '@/upload/UploadFeedback';
import { observeDialogs } from '@/components/common/dialogMedia';
import { fetchStoryHome } from '@/store/story';
import { resetSessionFeedSeed } from '@/utils/fastCache';

function AuthenticatedCallProvider() {
  const { user } = useUser();
  const pathname = usePathname();
  const [sessionId, setSessionId] = useState<string | null>(() =>
    getSessionUserId()
  );

  useEffect(() => {
    const syncId = () => setSessionId(getSessionUserId());
    syncId();
    return subscribeAuthSession(syncId);
  }, [pathname, user?._id, user?.id]);

  useEffect(() => {
    scheduleAppBootWarmup(user);
  }, [user]);

  const activeUserId = user?._id || user?.id || sessionId;
  if (!activeUserId) return null;
  return <CallProvider userId={activeUserId} />;
}

export default function ClientProviders({
  children,
}: {
  children: React.ReactNode;
}) {
  useEffect(observeDialogs, []);
  useEffect(() => {
    let timer: number | undefined;
    const refresh = () => {
      const owner = getSessionUserId();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (owner && owner === getSessionUserId()) void store.dispatch(fetchStoryHome({
          page: 1, limit: 10, seed: resetSessionFeedSeed('story'), forceFresh: true,
        }));
      }, 250);
    };
    window.addEventListener('ig-story-created', refresh);
    const unmount = mountUploads();
    return () => { unmount(); window.clearTimeout(timer); window.removeEventListener('ig-story-created', refresh); };
  }, []);
  useEffect(() => {
    initGlobalMediaAudioUnlock();

    const isMediaTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      const tag = target.tagName;
      if (tag === "IMG" || tag === "VIDEO" || tag === "PICTURE" || tag === "CANVAS") {
        return true;
      }
      return Boolean(target.closest("picture, video"));
    };

    const preventMediaContextOrDrag = (event: Event) => {
      if (isMediaTarget(event.target)) {
        event.preventDefault();
      }
    };

    const sanitizeMediaCopy = (event: ClipboardEvent) => {
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;
      const fragment = selection.getRangeAt(0).cloneContents();
      if (fragment.querySelector("img, video, picture, canvas")) {
        const plain = selection.toString();
        event.preventDefault();
        if (plain && event.clipboardData) {
          event.clipboardData.setData("text/plain", plain);
        }
      }
    };

    document.addEventListener("contextmenu", preventMediaContextOrDrag, { capture: true });
    document.addEventListener("dragstart", preventMediaContextOrDrag, { capture: true });
    document.addEventListener("copy", sanitizeMediaCopy, { capture: true });

    return () => {
      document.removeEventListener("contextmenu", preventMediaContextOrDrag, { capture: true });
      document.removeEventListener("dragstart", preventMediaContextOrDrag, { capture: true });
      document.removeEventListener("copy", sanitizeMediaCopy, { capture: true });
    };
  }, []);

  return (
    <ProtectedRoute>
      <Provider store={store}>
        <GlobalProvider>
          <StoryProvider>
            <LoadingBar />
            <IOSDetector />
            <VideoDebugPanel />
            <InboxSync />
            <UploadFeedback />
            <AuthenticatedCallProvider />
            {children}
          </StoryProvider>
        </GlobalProvider>
      </Provider>
    </ProtectedRoute>
  );
}
