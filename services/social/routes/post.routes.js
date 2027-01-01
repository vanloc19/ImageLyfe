import express from "express";
import {
  createPost,
  getPostUser,
  getPostById,
  deletePostById,
  addComment,
  getCommentsForItem,
  likePost,
  toggleCommentLike,
  getPublicPostSeo,
  getPublicSitemapPosts,
  getReels,
  getExplore,
  toggleSavePost,
  getSavedPosts,
  getTaggedPosts,
  updatePostTags,
  updatePostSettings,
} from "../controllers/post.controller.js";
import { sharePost, unsharePost, shareToStory } from "../controllers/share.controller.js";
import { verifyToken, optionalVerifyToken } from '@imagelyfe/common';
import { upload, acceptLegacy } from '@imagelyfe/media';

const router = express.Router();

router.post(
  "/create",
  verifyToken,
  acceptLegacy,
  upload.fields([
    { name: "files", maxCount: 10 },
    { name: "file", maxCount: 1 },
  ]),
  createPost
);
router.get("/getPostUser/:userId", optionalVerifyToken, getPostUser);
router.get("/getPostUser", optionalVerifyToken, (req, res, next) => {
  req.params.userId = String(req.query.username || "");
  return getPostUser(req, res, next);
});
router.delete("/delete/:postId", verifyToken, deletePostById);

// --- Saved / Bookmarked & Tagged posts (must be registered before /:postId) ---
router.get("/saved", verifyToken, getSavedPosts);
router.post("/save/:postId", verifyToken, toggleSavePost);
router.get("/tagged/:identifier", optionalVerifyToken, getTaggedPosts);
router.post("/:postId/share", verifyToken, sharePost);
router.delete("/:postId/share", verifyToken, unsharePost);
router.post("/:postId/story", verifyToken, shareToStory);
router.put("/:postId/tags", verifyToken, updatePostTags);
router.patch("/:postId/settings", verifyToken, updatePostSettings);

// --- Reels & Explore feeds (must be registered before /:postId) ---
router.get("/reels", optionalVerifyToken, getReels);
router.get("/explore", optionalVerifyToken, getExplore);

// --- Public read-only SEO routes (must be registered before /:postId) ---
router.get("/public/sitemap", getPublicSitemapPosts);
router.get("/public/video-sitemap", getPublicSitemapPosts);
router.get("/public/seo/:postId", getPublicPostSeo);

// --- Routes for Comments (phải đặt trước /:postId) ---
router.post("/comments/like/:commentId", verifyToken, toggleCommentLike);
router.post("/comments/:postId", verifyToken, addComment);
router.get("/comments/:itemType/:itemId", optionalVerifyToken, getCommentsForItem);

router.get("/:postId", optionalVerifyToken, getPostById);
router.post("/like/:postId", verifyToken, likePost);

export default router;
