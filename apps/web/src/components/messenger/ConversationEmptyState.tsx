"use client";

import { Edit, Search } from "lucide-react";

type ConversationEmptyStateProps = {
  searchQuery: string;
};

export function ConversationEmptyState(props: ConversationEmptyStateProps) {
  if (props.searchQuery) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <div className="w-16 h-16 bg-[var(--ig-secondary-background)] rounded-full flex items-center justify-center mb-4">
          <Search className="h-8 w-8 text-[var(--ig-secondary-text)]" />
        </div>
        <p className="text-[var(--ig-primary-text)] font-medium">
          Không tìm thấy kết quả
        </p>
        <p className="text-[var(--ig-secondary-text)] text-ig-body mt-1">
          Thử tìm kiếm với từ khóa khác hoặc kiểm tra danh sách bạn bè.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <div className="w-16 h-16 bg-[var(--ig-secondary-background)] rounded-full flex items-center justify-center mb-4">
        <Edit className="h-8 w-8 text-[var(--ig-secondary-text)]" />
      </div>
      <p className="text-[var(--ig-primary-text)] font-medium">
        Không có cuộc trò chuyện nào
      </p>
      <p className="text-[var(--ig-secondary-text)] text-ig-body mt-1">
        Bắt đầu cuộc trò chuyện mới với bạn bè hoặc tìm kiếm người dùng.
      </p>
    </div>
  );
}
