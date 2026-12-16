export const MessageSkeleton = () => {
  return (
    <div className="flex mb-4 items-end">
      <div className="w-8 h-8 rounded-full ig-skeleton mr-3 flex-shrink-0" />
      <div className="max-w-xs space-y-1.5">
        <div className="ig-skeleton rounded-2xl h-12 w-52" />
      </div>
    </div>
  );
};

export const MessageSkeletonRight = () => {
  return (
    <div className="flex mb-4 justify-end">
      <div className="max-w-xs flex flex-col items-end space-y-1.5">
        <div className="ig-skeleton rounded-2xl h-11 w-48" />
      </div>
    </div>
  );
};

export const MessageSkeletonShort = () => {
  return (
    <div className="flex mb-4 items-end">
      <div className="w-8 h-8 rounded-full ig-skeleton mr-3 flex-shrink-0" />
      <div className="ig-skeleton rounded-2xl h-9 w-36" />
    </div>
  );
};

export const MessageSkeletonRightShort = () => {
  return (
    <div className="flex mb-4 justify-end">
      <div className="ig-skeleton rounded-2xl h-9 w-32" />
    </div>
  );
};

export const MessengerChatSkeleton = () => {
  return (
    <div className="py-2" aria-hidden="true">
      <MessageSkeleton />
      <MessageSkeletonRightShort />
      <MessageSkeletonShort />
      <MessageSkeletonRight />
      <MessageSkeleton />
      <MessageSkeletonRightShort />
    </div>
  );
};

export const MessengerConversationSkeleton = ({
  preview = false,
}: {
  preview?: boolean;
}) => {
  return (
    <div
      aria-hidden="true"
      className={`flex-1 flex flex-col min-w-0 h-full ${
        preview ? "bg-[var(--ig-elevated-background)]" : "bg-[var(--ig-primary-background)]"
      }`}
    >
      {/* Header skeleton */}
      <div
        className={`flex items-center justify-between border-b border-[var(--ig-separator)] flex-shrink-0 ${
          preview ? "h-[56px] px-3" : "min-h-[76px] px-4 py-4"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`rounded-full ig-skeleton flex-shrink-0 ${
              preview ? "w-8 h-8" : "w-10 h-10"
            }`}
          />
          <div className="space-y-1.5 min-w-0">
            <div className="h-3.5 w-32 rounded-md ig-skeleton" />
            {!preview && <div className="h-3 w-20 rounded-md ig-skeleton" />}
          </div>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          <div className="w-7 h-7 rounded-full ig-skeleton" />
          <div className="w-7 h-7 rounded-full ig-skeleton" />
          {!preview && <div className="w-7 h-7 rounded-full ig-skeleton" />}
        </div>
      </div>

      {/* Messages area skeleton */}
      <div className="flex-1 min-h-0 overflow-hidden p-4 flex flex-col justify-end">
        <MessengerChatSkeleton />
      </div>

      {/* Composer bar skeleton */}
      <div className="p-4 flex-shrink-0">
        <div className="h-11 w-full rounded-full ig-skeleton" />
      </div>
    </div>
  );
};

export const MessengerEmptyStateSkeleton = () => {
  return (
    <div
      aria-hidden="true"
      className="flex-1 flex flex-col items-center justify-center text-center gap-4 p-6 bg-[var(--ig-primary-background)]"
    >
      <div className="w-24 h-24 rounded-full ig-skeleton" />
      <div className="h-6 w-44 rounded-md ig-skeleton" />
      <div className="h-4 w-72 max-w-full rounded-md ig-skeleton" />
      <div className="h-10 w-32 rounded-lg ig-skeleton mt-1" />
    </div>
  );
};
