import styles from "@/components/messenger/MessengerWorkspace.module.scss";

export const SiderBarSkeleton = ({
  preview = false,
}: {
  preview?: boolean;
}) => {
  return (
    <div
      aria-hidden="true"
      className={`bg-[var(--ig-primary-background)] border-r border-[var(--ig-separator)] flex flex-col w-full ${styles.sidebar}`}
      style={
        preview
          ? {
              width: "100%",
              minWidth: 0,
              maxWidth: "100%",
              background: "var(--ig-elevated-background)",
            }
          : {}
      }
    >
      <div className={`flex justify-between items-center px-4 py-3 border-b border-[var(--ig-separator)] ${styles.sidebarHeader}`}>
        <div className="flex items-center">
          <div className="md:hidden w-9 h-9 rounded-full mr-3 ig-skeleton" />
          <div className="h-6 ig-skeleton rounded-md w-28" />
          <div className="ml-2 h-4 w-4 ig-skeleton rounded" />
        </div>
        <div className="w-9 h-9 rounded-full ig-skeleton" />
      </div>

      {!preview && <div className={styles.searchArea}>
        <div className={`relative flex items-center rounded-full px-3 py-2 ig-skeleton ${styles.searchInput}`}>
          <div className="h-4 w-4 mr-2 flex-shrink-0" />
          <input disabled tabIndex={-1} className="flex-1 bg-transparent text-ig-body outline-none" />
        </div>
      </div>}

      {!preview && <div className="flex items-start px-5 pt-2 pb-2.5 min-h-[144px] flex-shrink-0">
        <div className="relative flex flex-col items-center w-[110px] pt-[40px]">
          <div className="absolute top-1 left-1/2 -translate-x-1/2 w-[100px] h-[44px] rounded-ig-bubble ig-skeleton" />
          <div className="w-[74px] h-[74px] rounded-full ig-skeleton" />
          <div className="mt-1.5 h-3.5 w-20 rounded ig-skeleton" />
        </div>
      </div>}

      <div className={`flex flex-col flex-1 min-h-0 overflow-hidden ${styles.chatList}`}>
        <div className={`flex px-4 pb-2 flex-shrink-0 ${styles.inboxTabs}`} hidden={preview}>
          {["Tin nhắn", "Tạo nhóm"].map((label) => (
            <div key={label} className="flex-1 py-2 px-4 mx-1 rounded-full text-ig-body font-medium text-center ig-skeleton">
              <span className="invisible">{label}</span>
            </div>
          ))}
        </div>
        <div
          className="flex-1 overflow-y-auto py-1"
          style={{ scrollbarWidth: "thin", scrollbarColor: "var(--ig-scroll-thumb) transparent" }}
        >
          {Array.from({ length: 7 }).map((_, index) => (
            <ChatItemSkeleton key={index} />
          ))}
        </div>
      </div>
    </div>
  );
};

export const ChatItemSkeleton = () => {
  return (
    <div className={`${styles.chatRow} flex items-center`}>
      <div className="w-12 h-12 rounded-full mr-3 flex-shrink-0 ig-skeleton" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center h-5 mb-0.5">
          <div className="h-3.5 ig-skeleton rounded w-24" />
        </div>
        <div className="flex items-center justify-between h-5">
          <div className="h-3 ig-skeleton rounded flex-1 mr-2" />
          <div className="h-3 ig-skeleton rounded w-10" />
        </div>
      </div>
    </div>
  );
};
