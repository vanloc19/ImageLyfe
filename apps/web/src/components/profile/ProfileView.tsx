"use client";

import Image from "next/image";
import { getOptimizedImageUrl } from '@/utils/mediaUrl';
import { User } from "@/types/User";
import styles from "./ProfileView.module.scss";
import Infor from "./ProfileInfo";
import Action from "./ProfileActions";
import TabProfile from "./ProfileTabs";
import AddStory from "@/components/story/AddStorySection";
import UploadAvatar from "./UploadAvatarModal";
import IsProfile from "./ProfileOwnerOnly";
import { useEffect, useState } from "react";
import HeaderProfile from "./ProfileHeader";
import StoryAvatarProfile from "./ProfileStoryAvatar";
import DiscoverPeople from "./DiscoverPeople";
import { MentionText } from "@/components/common/MentionText";
import { useStory } from "@/contexts/StoryContext";
import { useUser } from "@/hooks/useUser";
import { Plus } from "lucide-react";

export default function Profile({ user: initialUser }: { user: User }) {
  const { user: currentUser } = useUser();
  const [user, setUser] = useState<User>(initialUser);
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [showChoiceModal, setShowChoiceModal] = useState(false);
  const [showDiscover, setShowDiscover] = useState(true);
  const { openStory, isLoading: isStoryLoading } = useStory();

  useEffect(() => {
    setUser(initialUser);
  }, [initialUser]);

  // Keep own profile instantaneously synchronized with UserContext updates (avatar, bio, fullName, website, privacy)
  useEffect(() => {
    if (!currentUser) return;
    const isSameUser =
      (currentUser._id && user._id && currentUser._id === user._id) ||
      (currentUser.username &&
        user.username &&
        currentUser.username === user.username);
    if (!isSameUser) return;

    setUser((prev) => ({
      ...prev,
      fullName: currentUser.fullName ?? prev.fullName,
      profilePicture: currentUser.profilePicture || prev.profilePicture,
      bio: currentUser.bio ?? prev.bio,
      website: currentUser.website ?? prev.website,
      isPrivate:
        typeof currentUser.isPrivate === "boolean"
          ? currentUser.isPrivate
          : prev.isPrivate,
      showThreadsBadge:
        typeof currentUser.showThreadsBadge === "boolean"
          ? currentUser.showThreadsBadge
          : prev.showThreadsBadge,
    }));
  }, [currentUser, user._id, user.username]);

  const handleAvatarClick = () => {
    if (user.hasStories) {
      setShowChoiceModal(true);
    } else {
      setShowAvatarModal(true);
    }
  };

  const handleAvatarChange = (newAvatarUrl: string | null) => {
    if (!newAvatarUrl) return;
    setUser((prev) => ({
      ...prev,
      profilePicture: newAvatarUrl,
    }));
  };

  return (
    <div className={styles.container}>
      <HeaderProfile user={user} />
      <div className={styles.content}>
        <div className={styles.header}>
          <IsProfile
            profileId={user.id || user.username}
            fallback={
              <>
                {user.hasStories ? (
                  <div className={styles.hasStories}>
                    <StoryAvatarProfile
                      author={user}
                      hasStories={true}
                      hasViewed={Boolean(user.hasViewedStories)}
                    />
                  </div>
                ) : (
                  <div className={styles.avatar}>
                    <Image
                      key={user.profilePicture}
                      src={getOptimizedImageUrl(user.profilePicture, 320, 'avatar')}
                      alt="avatar"
                      width={150}
                      height={150}
                      unoptimized={
                        user.profilePicture.startsWith("data:") ||
                        user.profilePicture.startsWith("blob:")
                      }
                      className={styles.avatarImage}
                    />
                  </div>
                )}
              </>
            }
          >
            <div className={styles.ownerAvatarWrap}>
              {user.hasStories ? (
                <div className={styles.hasStories}>
                  <StoryAvatarProfile
                    author={user}
                    hasStories={true}
                    hasViewed={Boolean(user.hasViewedStories)}
                    profileOpen={true}
                    onClick={handleAvatarClick}
                  />
                </div>
              ) : (
                <div
                  className={styles.avatar}
                  onClick={handleAvatarClick}
                  role="button"
                  tabIndex={0}
                  aria-label="Thay đổi ảnh đại diện"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleAvatarClick();
                    }
                  }}
                >
                  <Image
                    key={user.profilePicture}
                    src={getOptimizedImageUrl(user.profilePicture, 320, 'avatar')}
                    alt="avatar"
                    width={150}
                    height={150}
                    unoptimized={
                      user.profilePicture.startsWith("data:") ||
                      user.profilePicture.startsWith("blob:")
                    }
                    className={styles.avatarImage}
                  />
                </div>
              )}
              <button
                type="button"
                className={styles.avatarPlusBadge}
                onClick={handleAvatarClick}
                aria-label="Cập nhật ảnh đại diện hoặc thêm tin"
              >
                <Plus size={14} strokeWidth={2.75} />
              </button>
            </div>
          </IsProfile>

          <Infor user={user} />
        </div>

        {/* Mobile identity pill & bio section matching 47586cb2 & 9a8f9278 */}
        <div className={styles.mobileBioSection}>
          <div className={styles.handlePill}>
            <span>@ {user.username}</span>
          </div>
          {user.bio && (
            <p className={styles.mobileBioText}>
              <MentionText text={user.bio} />
            </p>
          )}
          {user.website && (
            <a
              href={
                user.website.startsWith("http://") ||
                user.website.startsWith("https://")
                  ? user.website
                  : `https://${user.website}`
              }
              target="_blank"
              rel="noopener noreferrer"
              className={styles.mobileWebsiteLink}
            >
              {user.website.replace(/^https?:\/\//i, "")}
            </a>
          )}
        </div>

        <div className={styles.actions}>
          <Action
            user={user}
            showDiscover={showDiscover}
            onToggleDiscover={() => setShowDiscover((v) => !v)}
          />
        </div>

        {/* Discover nearby people to follow — strictly on the local user's own profile */}
        <IsProfile profileId={user.username || user._id}>
          <DiscoverPeople visible={showDiscover} currentProfileId={user._id} />
        </IsProfile>

        {/* Highlights row */}
        <AddStory
          profileId={user._id || user.username}
          username={user.username}
        />

        {/* Posts / Saved / Tagged tabs */}
        <TabProfile user={user} />
      </div>

      {/* Dark ImageLyfe-style Story vs Avatar choice modal */}
      {showChoiceModal && (
        <div
          className="fixed inset-0 z-[1190] flex items-center justify-center bg-black/65 px-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowChoiceModal(false);
          }}
        >
          <div className="w-full max-w-[400px] bg-[var(--ig-elevated-background)] border border-[var(--ig-border-subtle)] rounded-ig-card overflow-hidden shadow-2xl text-center">
            <button
              type="button"
              className="w-full h-12 text-ig-body font-semibold text-[var(--ig-primary-text)] hover:bg-[var(--ig-hover-subtle)] transition-colors"
              onClick={async () => {
                setShowChoiceModal(false);
                if (!isStoryLoading) {
                  await openStory(user, 0);
                }
              }}
            >
              Xem tin
            </button>
            <button
              type="button"
              className="w-full h-12 text-ig-body font-bold text-[#4a5df9] border-t border-[var(--ig-elevated-separator)] hover:bg-[var(--ig-hover-subtle)] transition-colors"
              onClick={() => {
                setShowChoiceModal(false);
                setShowAvatarModal(true);
              }}
            >
              Thay đổi ảnh đại diện
            </button>
            <button
              type="button"
              className="w-full h-12 text-ig-body font-normal text-[var(--ig-primary-text)] border-t border-[var(--ig-elevated-separator)] hover:bg-[var(--ig-hover-subtle)] transition-colors"
              onClick={() => setShowChoiceModal(false)}
            >
              Hủy
            </button>
          </div>
        </div>
      )}

      {/* Official ImageLyfeAvatar Upload Modal */}
      {showAvatarModal && (
        <UploadAvatar
          currentAvatar={user.profilePicture}
          onClose={() => setShowAvatarModal(false)}
          onAvatarChange={handleAvatarChange}
        />
      )}
    </div>
  );
}
