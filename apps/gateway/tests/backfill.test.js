import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudinaryOriginalUrl, isCloudinary } from '../../../scripts/backfillCloudinaryMedia.js';

test('cloudinaryOriginalUrl strips transform chain and keeps version/folder path', () => {
  assert.deepEqual(
    cloudinaryOriginalUrl('https://res.cloudinary.com/dn9timn1l/video/upload/v1796600398/reels-virtual/rv_abc.mp4'),
    { url: 'https://res.cloudinary.com/dn9timn1l/video/upload/v1796600398/reels-virtual/rv_abc.mp4', resourceType: 'video' }
  );
  assert.deepEqual(
    cloudinaryOriginalUrl('https://res.cloudinary.com/dn9timn1l/video/upload/f_mp4,vc_h264,ac_aac,q_auto/v1796/reels/x.mp4'),
    { url: 'https://res.cloudinary.com/dn9timn1l/video/upload/v1796/reels/x.mp4', resourceType: 'video' }
  );
  assert.deepEqual(
    cloudinaryOriginalUrl('https://res.cloudinary.com/dn9timn1l/image/upload/so_1.0,w_480,c_limit/posts/abc.jpg'),
    { url: 'https://res.cloudinary.com/dn9timn1l/image/upload/posts/abc.jpg', resourceType: 'image' }
  );
  assert.deepEqual(
    cloudinaryOriginalUrl('https://res.cloudinary.com/dn9timn1l/image/upload/posts/abc.jpg'),
    { url: 'https://res.cloudinary.com/dn9timn1l/image/upload/posts/abc.jpg', resourceType: 'image' }
  );
  assert.equal(cloudinaryOriginalUrl('https://ik.imagekit.io/imagelyfe/a.jpg'), null);
  assert.equal(isCloudinary('https://res.cloudinary.com/x/image/upload/a.jpg'), true);
  assert.equal(isCloudinary('https://ik.imagekit.io/imagelyfe/a.jpg'), false);
});
