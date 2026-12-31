import React from "react";
import Image from "next/image";
import { useStory } from "@/contexts/StoryContext";
import StoryRingProfile from "./ProfileStoryRing";

interface AuthorType {
  _id: string;
  username: string;
  profilePicture?: string;
  checkMark?: boolean;
}

interface StoryAvatarProfileProps {
  author: AuthorType;
  hasStories?: boolean;
  showUsername?: boolean;
  className?: string;
  initialIndex?: number;
  hasViewed?: boolean;
  onClick?: () => void | Promise<void>;
  profileOpen?: boolean;
}

const StoryAvatarProfile: React.FC<StoryAvatarProfileProps> = ({
  author,
  hasStories = true,
  className = "",
  initialIndex = 0,
  hasViewed,
  profileOpen,
  onClick,
}) => {
  const {
    openStory,
    isLoading: isStoryContextLoading,
    isAuthorViewed,
    prefetchStoryAuthors,
  } = useStory();
  const isCurrentlyViewed = author?._id
    ? isAuthorViewed(author._id, hasViewed)
    : false;

  const handleClick = async () => {
    if (!hasStories || isStoryContextLoading || !author?._id) return;
    if (profileOpen && onClick) {
      onClick();
    } else {
      await openStory(author, initialIndex);
    }
  };

  return (
    <div
      className={`flex flex-col items-center cursor-pointer w-full h-full ${className}`}
      onClick={handleClick}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse" && hasStories && !profileOpen && author?._id) {
          prefetchStoryAuthors([author], 1);
        }
      }}
    >
      <div className="relative flex items-center justify-center w-full h-full">
        <StoryRingProfile
          hasStories={hasStories}
          isViewed={isCurrentlyViewed}
          className="w-full h-full"
        >
          <div className="relative w-full h-full aspect-square rounded-full overflow-hidden bg-[var(--ig-primary-background)]">
            <Image
              src={author.profilePicture || "/api/placeholder/150/150"}
              alt={author.username}
              fill
              sizes="150px"
              className="object-cover rounded-full"
              priority
            />
          </div>
        </StoryRingProfile>
      </div>
    </div>
  );
};

export default StoryAvatarProfile;
