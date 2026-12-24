"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import PostModal from "./PostModal";
import { getPostById } from "@/services/PostService";
import { Post } from "@/types/Home";
import styles from "./PostDetailClient.module.scss";
import { PostDetailSkeleton } from "@/components/skeleton/FeedSkeleton";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";

export default function PostDetailClient() {
  const params = useParams();
  const [post, setPost] = useState<Post | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const showSkeleton = useDelayedLoading(loading, 150);

  useEffect(() => {
    const fetchPost = async () => {
      try {
        setLoading(true);
        setError(null);

        // Lấy ID từ URL params
        const postId = params.id as string;

        if (!postId) {
          setError("ID bài viết không hợp lệ");
          return;
        }

        // Gọi API để lấy thông tin bài viết
        const postData = await getPostById(postId);

        if (!postData) {
          setError("Không tìm thấy bài viết");
          return;
        }

        setPost(postData);
      } catch {
        setError("Có lỗi xảy ra khi tải bài viết");
      } finally {
        setLoading(false);
      }
    };

    fetchPost();
  }, [params.id]);

  // Loading state
  if (loading) {
    return showSkeleton ? <PostDetailSkeleton /> : null;
  }

  // Error state
  if (error) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen">
        <h1 className="text-ig-display font-bold text-[#ed4956] mb-4">Lỗi</h1>
        <p className="text-[var(--ig-secondary-text)] mb-4">{error}</p>
        <button
          onClick={() => window.history.back()}
          className="px-4 py-2 bg-[#4a5df9] text-white rounded-lg hover:bg-[#4150f7]"
        >
          Quay lại
        </button>
      </div>
    );
  }

  // Post not found
  if (!post) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen">
        <h1 className="text-ig-display font-bold text-[var(--ig-primary-text)] mb-4">
          Không tìm thấy bài viết
        </h1>
        <p className="text-[var(--ig-secondary-text)] mb-4">
          Bài viết bạn đang tìm kiếm không tồn tại hoặc đã bị xóa.
        </p>
        <button
          onClick={() => window.history.back()}
          className="px-4 py-2 bg-[#4a5df9] text-white rounded-lg hover:bg-[#4150f7]"
        >
          Quay lại
        </button>
      </div>
    );
  }

  // Render PostModal với detail mode
  return (
    <div className={styles.postDetailContainer}>
      <PostModal post={post} detail={true} />
    </div>
  );
}
