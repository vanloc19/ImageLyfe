import React from "react";
import profileStyles from '@/components/profile/ProfileView.module.scss';
import tabStyles from '@/components/profile/ProfileTabs.module.scss';

export function SkeletonBox({
  className = "",
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return <div className={`ig-skeleton ${className}`} style={style} />;
}

export function SuggestionsSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className="space-y-3 py-1">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="flex items-center justify-between gap-3 py-1">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <SkeletonBox className="w-9 h-9 rounded-full flex-shrink-0" />
            <div className="flex-1 space-y-1.5 min-w-0">
              <SkeletonBox className="h-3.5 w-28 rounded" />
              <SkeletonBox className="h-3 w-20 rounded" />
            </div>
          </div>
          <SkeletonBox className="h-4 w-14 rounded" />
        </div>
      ))}
    </div>
  );
}

export function NotificationListSkeleton({ count = 6 }: { count?: number }) {
  const firstGroup = Math.min(3, count);
  const secondGroup = Math.max(0, count - firstGroup);
  const renderRow = (idx: number) => {
    const isFollowRow = idx % 3 === 1;
    return (
      <div key={idx} className="flex items-center gap-3 px-5 py-2.5">
        <SkeletonBox className="w-11 h-11 rounded-full flex-shrink-0" />
        <div className="flex-1 min-w-0 space-y-1.5">
          <SkeletonBox
            className={`h-3.5 rounded ${
              idx % 2 === 0 ? "w-[88%]" : "w-[74%]"
            }`}
          />
          <SkeletonBox
            className={`h-3 rounded ${
              isFollowRow ? "w-[52%]" : "w-[60%]"
            }`}
          />
        </div>
        {isFollowRow ? (
          <SkeletonBox className="h-8 w-[76px] rounded-lg flex-shrink-0" />
        ) : (
          <SkeletonBox className="w-11 h-11 rounded-ig-button flex-shrink-0" />
        )}
      </div>
    );
  };

  return (
    <div aria-hidden="true">
      <section className="border-t border-[var(--ig-border-subtle)] pt-1">
        <div className="px-5 pt-3.5 pb-2">
          <SkeletonBox className="h-4 w-20 rounded" />
        </div>
        {Array.from({ length: firstGroup }).map((_, idx) => renderRow(idx))}
      </section>
      {secondGroup > 0 && (
        <section className="border-t border-[var(--ig-border-subtle)] mt-2 pt-1">
          <div className="px-5 pt-3.5 pb-2">
            <SkeletonBox className="h-4 w-24 rounded" />
          </div>
          {Array.from({ length: secondGroup }).map((_, idx) =>
            renderRow(idx + firstGroup)
          )}
        </section>
      )}
    </div>
  );
}

export function UserListSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="space-y-2 px-4 py-3">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="flex items-center justify-between gap-3 py-1.5">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <SkeletonBox className="w-11 h-11 rounded-full flex-shrink-0" />
            <div className="flex-1 space-y-1.5 min-w-0">
              <SkeletonBox className="h-3.5 w-28 rounded" />
              <SkeletonBox className="h-3 w-36 rounded" />
            </div>
          </div>
          <SkeletonBox className="h-8 w-20 rounded-md flex-shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function PostDetailSkeleton() {
  return (
    <div className="flex items-center justify-center min-h-[85vh] px-4 py-6">
      <div className="w-full max-w-[1000px] h-[82vh] max-h-[760px] bg-[var(--ig-primary-background)] border border-[var(--ig-separator)] rounded flex flex-col md:flex-row overflow-hidden">
        <div className="flex-1 min-h-[300px] bg-[var(--ig-primary-background)] p-4 flex items-center justify-center">
          <SkeletonBox className="w-full h-full rounded" />
        </div>
        <div className="w-full md:w-[440px] border-t md:border-t-0 md:border-l border-[var(--ig-separator)] flex flex-col">
          <div className="flex items-center gap-3 p-4 border-b border-[var(--ig-separator)]">
            <SkeletonBox className="w-8 h-8 rounded-full flex-shrink-0" />
            <div className="flex-1 space-y-1.5">
              <SkeletonBox className="h-3.5 w-28 rounded" />
              <SkeletonBox className="h-3 w-40 rounded" />
            </div>
          </div>
          <div className="flex-1 p-4 space-y-4 overflow-hidden">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="flex items-start gap-3">
                <SkeletonBox className="w-8 h-8 rounded-full flex-shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <SkeletonBox className="h-3.5 w-24 rounded" />
                  <SkeletonBox className="h-3.5 w-4/5 rounded" />
                </div>
              </div>
            ))}
          </div>
          <div className="p-4 border-t border-[var(--ig-separator)] space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex gap-3">
                <SkeletonBox className="w-6 h-6 rounded" />
                <SkeletonBox className="w-6 h-6 rounded" />
              </div>
              <SkeletonBox className="w-6 h-6 rounded" />
            </div>
            <SkeletonBox className="h-3.5 w-24 rounded" />
            <SkeletonBox className="h-9 w-full rounded" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProfileSkeleton() {
  return (
    <div aria-hidden="true" className={profileStyles.container}>
      <div className="hidden max-[480px]:block h-11 mb-2.5" />
      <div className={profileStyles.header}>
        <SkeletonBox className={`${profileStyles.avatar} flex-shrink-0`} />
        <div className="flex-1 min-w-0 space-y-4">
          <SkeletonBox className="h-8 w-40 max-w-full rounded" />
          <SkeletonBox className="h-4 w-28 rounded" />
          <SkeletonBox className="h-4 w-72 max-w-full rounded" />
          <SkeletonBox className="h-4 w-48 max-w-full rounded" />
        </div>
      </div>
      <div className={`${profileStyles.actions} flex gap-2.5`}>
        <SkeletonBox className="h-11 max-[480px]:h-[38px] flex-1 rounded-xl" />
        <SkeletonBox className="h-11 max-[480px]:h-[38px] flex-1 rounded-xl" />
      </div>
      <div className={tabStyles.tabContainer}><div className={tabStyles.tabs}><div className={tabStyles.tab} /></div></div>
      <div className={tabStyles.postGrid}>
        {Array.from({ length: 8 }).map((_, idx) => (
          <SkeletonBox key={idx} className={tabStyles.postTile} />
        ))}
      </div>
    </div>
  );
}
