import LoadingSpinner from "@/components/common/LoadingSpinner";

export default function PostDetailLoading() {
  return (
    <div data-post-detail-loading="true">
      <LoadingSpinner />
    </div>
  );
}
