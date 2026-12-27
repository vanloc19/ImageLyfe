#!/usr/bin/env node
// Inspects (and optionally audits real DB posts with --check-db) how Home feed
// virtual video posts are enriched into single-video, video+photo, and 5–6 slide
// multi-video carousels. Safe by default: never mutates DB rows automatically.

import dotenv from "dotenv";
import { VIRTUAL_HOME_FEED, VIRTUAL_REELS_FEED } from "@imagelyfe/common";

dotenv.config({ path: "apps/gateway/.env" });
dotenv.config({ path: ".env" });

const checkDb = process.argv.includes("--check-db");

const videoPosts = VIRTUAL_HOME_FEED.filter((p) => p.type === "video");
const stats = {
  totalHomeVideos: videoPosts.length,
  singleVideo: 0,
  videoPlusImages: 0,
  multiVideoPure: 0,
  multiVideoMixed: 0,
  slideCountDist: {},
  duplicateUrlPosts: 0,
  missingVideoPosterSlides: 0,
};

const samples = {
  videoPlusImages: null,
  multiVideoPure: null,
  multiVideoMixed: null,
};

for (const post of videoPosts) {
  const media = Array.isArray(post.media) ? post.media : [];
  const urls = media.map((m) => m?.url).filter(Boolean);
  if (new Set(urls).size !== urls.length) {
    stats.duplicateUrlPosts++;
  }
  const vidSlides = media.filter((m) => m?.type === "video");
  const imgSlides = media.filter((m) => m?.type === "image");
  for (const vs of vidSlides) {
    if (String(vs.url || "").includes(".r2.dev") && !vs.posterUrl) {
      stats.missingVideoPosterSlides++;
    }
  }
  stats.slideCountDist[media.length] = (stats.slideCountDist[media.length] || 0) + 1;

  if (media.length <= 1) {
    stats.singleVideo++;
  } else if (vidSlides.length === 1 && imgSlides.length > 0) {
    stats.videoPlusImages++;
    if (!samples.videoPlusImages) {
      samples.videoPlusImages = { _id: post._id, author: post.author?.username, slides: media.length, videos: vidSlides.length, images: imgSlides.length };
    }
  } else if (vidSlides.length > 1 && imgSlides.length === 0) {
    stats.multiVideoPure++;
    if (!samples.multiVideoPure) {
      samples.multiVideoPure = { _id: post._id, author: post.author?.username, slides: media.length, videos: vidSlides.length, images: imgSlides.length };
    }
  } else {
    stats.multiVideoMixed++;
    if (!samples.multiVideoMixed) {
      samples.multiVideoMixed = { _id: post._id, author: post.author?.username, slides: media.length, videos: vidSlides.length, images: imgSlides.length };
    }
  }
}

const reelsMultiCount = VIRTUAL_REELS_FEED.filter((r) => (r.media || []).length > 1).length;

console.log("=== VIRTUAL_HOME_FEED Video Carousel Summary ===");
console.log(JSON.stringify({ ...stats, reelsMultiCount, samples }, null, 2));

if (checkDb) {
  const { connectDB, Post } = await import("@imagelyfe/db");
  await connectDB();
  const realVideos = await Post.find({ type: "video" })
    .populate("author", "username")
    .select("_id author type media fileUrl")
    .lean();
  console.log("=== Real DB Video Posts (dry-run audit) ===");
  console.log("count:", realVideos.length);
  for (const p of realVideos) {
    console.log({
      _id: String(p._id),
      author: p.author?.username,
      slides: Array.isArray(p.media) ? p.media.length : 0,
    });
  }
  process.exit(0);
}
