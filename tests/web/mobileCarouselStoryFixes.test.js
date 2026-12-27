import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const read = (relPath) => fs.readFileSync(path.join(repoRoot, relPath), "utf8");

test("mobile mixed carousel locks track inside viewport and clamps min aspect-ratio", () => {
  const carouselCss = read("apps/web/src/components/common/MediaCarousel.module.scss");
  const homeFeed = read("apps/web/src/components/feed/HomeFeed.tsx");

  const viewportBlock = carouselCss.match(/\.viewport\s*\{[\s\S]*?\}/)?.[0] || "";
  assert.match(
    viewportBlock,
    /\bflex\s*:\s*1\b/,
    ".viewport must keep flex: 1 so PostModal/PostDetail never collapse to height 0",
  );

  const trackBlock = carouselCss.match(/\.track\s*\{[\s\S]*?\}/)?.[0] || "";
  assert.match(trackBlock, /position\s*:\s*absolute;/);
  assert.match(trackBlock, /inset\s*:\s*0;/);

  const slideBlock = carouselCss.match(/\.slide\s*\{[\s\S]*?\}/)?.[0] || "";
  assert.match(slideBlock, /align-items\s*:\s*center;/);
  assert.match(slideBlock, /justify-content\s*:\s*center;/);

  assert.match(homeFeed, /MOBILE_CAROUSEL_MIN_ASPECT\s*=\s*1\s*\/\s*1\.45/);
  assert.match(homeFeed, /Math\.max\(MOBILE_CAROUSEL_MIN_ASPECT,\s*clampedMinCarouselRatio\)/);
});

test("story heart/reply preserves video poster end-to-end and renders compact video preview", () => {
  const storyViewer = read("apps/web/src/components/story/StoryViewer.tsx");
  const messengerService = read("apps/web/src/services/MessengerService.ts");
  const messengerCtrl = read("services/chat/controllers/messenger.controller.js");
  const messageList = read("apps/web/src/components/messenger/MessageList.tsx");
  const videoPlayer = read("apps/web/src/components/common/VideoPlayer.tsx");

  assert.match(
    storyViewer,
    /story\.posterUrl\s*\|\|\s*getVideoPosterUrl\(story\.mediaUrl,\s*story\.posterUrl\)/,
  );
  assert.match(messengerService, /posterUrl:\s*storyMedia\.posterUrl/);
  assert.match(messengerCtrl, /posterUrl:\s*bodyPosterUrl/);
  assert.match(messengerCtrl, /posterUrl:\s*populatedMessage\.posterUrl\s*\|\|\s*null/);
  assert.match(messengerCtrl, /posterUrl:\s*msg\.isRecalled\s*\?\s*null\s*:\s*msg\.posterUrl\s*\|\|\s*null/);
  assert.match(messageList, /getVideoPosterUrl\(msg\.mediaUrl,\s*msg\.posterUrl\)/);

  assert.match(videoPlayer, /const expectsPoster = Boolean\(posterSrc\) && !posterFailed;/);
  assert.match(videoPlayer, /#t=0\.001/);
  assert.match(videoPlayer, /loading="eager"/);
});

test("mobile story modal portals to document.body above all stacking contexts", () => {
  const storyViewer = read("apps/web/src/components/story/StoryViewer.tsx");
  const storyCss = read("apps/web/src/components/story/StoryModal.module.scss");

  assert.match(storyViewer, /import\s*\{\s*createPortal\s*\}\s*from\s*"react-dom"/);
  assert.match(storyViewer, /createPortal\(modalNode,\s*document\.body\)/);
  assert.match(storyViewer, /data-story-modal-root="true"/);
  assert.match(storyViewer, /z-\[1300\]/);
  assert.match(storyCss, /isolation\s*:\s*isolate;/);
  assert.match(storyCss, /z-index\s*:\s*1300;/);
});

test("story detail route fetches story directly by ID instead of hanging on loading", () => {
  const routes = read("services/social/routes/story.routes.js");
  const ctrl = read("services/social/controllers/story.controller.js");
  const virtualStories = read("packages/common/helper/virtualStories.js");
  const service = read("apps/web/src/services/StoryService.ts");
  const page = read("apps/web/src/app/(main)/story/[id]/page.tsx");

  assert.match(routes, /router\.get\('\/item\/:storyId',\s*optionalVerifyToken,\s*getStoryByStoryId\)/);
  assert.match(ctrl, /export const getStoryByStoryId = async/);
  assert.match(virtualStories, /export async function getVirtualStoryGroupByStoryId/);
  assert.match(service, /export const getStoryByStoryId = async/);
  assert.match(page, /getStoryByStoryId\(activeStoryId\)/);
  assert.match(page, /data-story-not-found="true"/);
});

test("mobile post modal and detail lock carousel height to tallest slide like Home", () => {
  const postModal = read("apps/web/src/components/post/PostModal.tsx");
  const postCss = read("apps/web/src/components/post/PostModal.module.scss");

  assert.match(postModal, /postSlideRatiosCache/);
  assert.match(postModal, /onMediaDimensions=\{recordSlideRatio\}/);
  assert.match(postModal, /hasMixedCarouselAspect/);
  assert.match(postModal, /lockedMobileRatio\s*=\s*\n\s*isMultiMedia && minCarouselRatio !== null \? minCarouselRatio : mediaAspect/);
  assert.match(postModal, /mobileMinAspect\s*=\s*\n\s*viewport\.w > 0 \? Math\.max\(0\.5625,\s*viewport\.w \/ mobileMaxMediaH\) : 0\.69/);
  assert.match(postModal, /hasMixedCarouselAspect\s*\n\s*\? "contain"\s*\n\s*: "cover"/);
  assert.match(postCss, /max-height:\s*min\(calc\(100dvh - 196px\),\s*560px\);[\s\S]{0,120}transition:\s*none;/);
});
