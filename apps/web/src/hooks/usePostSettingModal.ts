import React, { useState } from "react";
import type { Post } from "@/types/Home";
import PostSetting from "@/components/post/PostSettingModal";
import { deletePostById } from "@/services/PostService";

export function usePostSettingModal(onPostDeleted?: (postId: string) => void) {
  const [showPostSettings, setShowPostSettings] = useState(false);
  const [selectedPostForSettings, setSelectedPostForSettings] =
    useState<Post | null>(null);

  const handleOpenPostSettings = (post: Post, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedPostForSettings(post);
    setShowPostSettings(true);
  };

  const handleClosePostSettings = () => {
    setShowPostSettings(false);
    setSelectedPostForSettings(null);
  };

  const handlePostSettingAction = async (action: string) => {
    if (action === "delete" && selectedPostForSettings) {
      try {
        await deletePostById(selectedPostForSettings._id);
        if (onPostDeleted) {
          onPostDeleted(selectedPostForSettings._id);
        }
        handleClosePostSettings();
      } catch {
        // handled silently
      }
    }
  };

  function renderModal() {
    if (showPostSettings && selectedPostForSettings) {
      return React.createElement(PostSetting, {
        onClose: handleClosePostSettings,
        onAction: handlePostSettingAction,
        profileId: selectedPostForSettings.author.username,
      });
    }
    return null;
  }

  return {
    showPostSettings,
    selectedPostForSettings,
    handleOpenPostSettings,
    handleClosePostSettings,
    handlePostSettingAction,
    renderModal,
  };
}
