// Explore page 1 fetched at boot, shared by the swipe preview and ExploreView.
import { getExplorePosts } from "@/services/PostService";
import type { Post } from "@/types/Home";
import { getSessionUserId } from "@/utils/authSession";
import { resetSessionFeedSeed } from "@/utils/fastCache";

type Warm = { owner: string; seed: number; at: number; data: { posts: Post[]; hasMore: boolean } };
let warm: Warm | null = null;

export async function warmExplore(): Promise<void> {
  const owner = getSessionUserId() || "";
  const seed = resetSessionFeedSeed("explore");
  const data = await getExplorePosts(1, 24, seed, { keepCache: true });
  warm = { owner, seed, at: Date.now(), data };
}

export function peekWarmExplore(): Warm | null {
  if (!warm || warm.owner !== (getSessionUserId() || "") || Date.now() - warm.at > 180_000) return null;
  return warm;
}

/** One-shot: a later pull-to-refresh must hit the network. */
export function takeWarmExplore(): Warm | null {
  const hit = peekWarmExplore();
  warm = null;
  return hit;
}
