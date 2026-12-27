import {
  createCommentForPost,
  createCommentForReel,
  createReplyForComment,
  emitCommentsListForItem,
  getCommentsListForItem,
} from '../services/comment.service.js';
import { viewStory } from '../services/story.service.js';
import { isVirtualStoryId, markVirtualStoryViewed, invalidateCacheByPrefix } from '@imagelyfe/common';
import { toggleCommentLike, likePost } from '../controllers/post.controller.js';

export function registerSocket(socket, io) {
  // Bổ sung xử lý comment realtime
  socket.on('comment:typing', ({ itemId, itemType, user }) => {
    const roomName = `${itemType}_${itemId}`;
    socket.to(roomName).emit('comment:typing', {
      itemId,
      user: {
        id: user.id,
        username: user.username,
        profilePicture: user.profilePicture
      }
    });
  });

  socket.on('comment:stopTyping', ({ itemId, itemType, userId }) => {
    const roomName = `${itemType}_${itemId}`;
    socket.to(roomName).emit('comment:stopTyping', {
      itemId,
      userId
    });
  });

  // Xử lý reaction cho comment
  socket.on('comment:react', ({ commentId, reaction, user }) => {
    // Phát sự kiện tới tất cả client trong room của post/reel chứa comment
    socket.broadcast.emit('comment:reacted', {
      commentId,
      reaction,
      user: {
        id: user.id,
        username: user.username,
        profilePicture: user.profilePicture
      }
    });
  });

  // Xử lý xóa comment
  socket.on('comment:delete', async ({ commentId, itemId, itemType }) => {
    const roomName = `${itemType}_${itemId}`;
    io.in(roomName).emit('comment:deleted', {
      commentId,
      itemId
    });
    // Emit lại danh sách comment mới nhất
    await emitCommentsListForItem(itemId, itemType, 10);
  });

  // Xử lý edit comment
  socket.on('comment:edit', async ({ commentId, newText, itemId, itemType }) => {
    const roomName = `${itemType}_${itemId}`;
    io.in(roomName).emit('comment:edited', {
      commentId,
      newText,
      itemId
    });
    // Emit lại danh sách comment mới nhất
    await emitCommentsListForItem(itemId, itemType, 10);
  });

  // Thêm xử lý tạo comment mới
  socket.on('comment:create', async ({ authorId, itemId, itemType, text, parentId }) => {
    try {
      if (!authorId || !itemId || !text?.trim()) return;
      const normalizedType = itemType === 'reel' ? 'reel' : 'post';

      if (parentId) {
        await createReplyForComment(authorId, parentId, text, itemId, normalizedType);
      } else if (normalizedType === 'post') {
        await createCommentForPost(authorId, itemId, text);
      } else {
        await createCommentForReel(authorId, itemId, text);
      }
    } catch (error) {
      console.error('Lỗi tạo bình luận qua socket:', error);
      socket.emit('comments:error', { message: 'Không thể tạo bình luận' });
    }
  });

  // XỬ LÝ REALTIME LIKE COMMENT
  socket.on('comment:like', async ({ commentId, userId, itemId, itemType = 'post' }) => {
    try {
      if (!commentId || !userId) return;
      const req = { params: { commentId }, user: { id: userId } };
      let resultData = null;
      const res = {
        status: () => res,
        json: (data) => {
          resultData = data;
        }
      };
      await toggleCommentLike(req, res);
      if (resultData && resultData.success) {
        const roomName = `${itemType === 'reel' ? 'reel' : 'post'}_${itemId}`;
        io.to(roomName).emit('comment:liked', {
          commentId,
          itemId,
          userId,
          isLiked: resultData.isLiked,
          likeCount: resultData.likeCount
        });
      }
    } catch (error) {
      console.error('Lỗi like bình luận qua socket:', error);
    }
  });

  // XỬ LÝ REALTIME LIKE BÀI VIẾT
  socket.on('post:like', async ({ postId, userId }) => {
    try {
      if (!postId || !userId) return;
      const req = { params: { postId }, user: { id: userId } };
      let isLike = false;
      let totalLikes = 0;
      let succeeded = false;
      const res = {
        status: () => res,
        json: (data) => {
          if (data && data.success) {
            succeeded = true;
            isLike = data.isLike;
            totalLikes = data.totalLikes || 0;
          }
        }
      };
      await likePost(req, res);
      if (succeeded) {
        const roomName = `post_${postId}`;
        io.to(roomName).emit('post:liked', {
          postId,
          userId,
          isLike,
          totalLikes
        });
      }
    } catch (error) {
      console.error('Lỗi like bài viết qua socket:', error);
    }
  });

  // Lấy danh sách comment qua socket (realtime)
  socket.on('comments:get', async ({ itemId, itemType, limit = 10, userId, skip = 0 }) => {
    try {
      const { comments, metrics } = await getCommentsListForItem(itemId, itemType, limit, userId, skip);
      const roomName = `${itemType}_${itemId}`;
      // Emit realtime cho tất cả client trong room (không chỉ socket.emit)
      io.in(roomName).emit('comments:updated', { comments, metrics, itemId, itemType, skip, limit });
    } catch (error) {
      socket.emit('comments:error', { message: 'Không thể lấy danh sách bình luận' });
    }
  });

  // XỬ LÝ REALTIME VIEW STORY
  socket.on('story:view', async ({ storyId, userId }) => {
    try {
      if (!storyId || !userId) return;
      // Join room story_<storyId> để nhận realtime
      const roomName = `story_${storyId}`;
      socket.join(roomName);
      if (isVirtualStoryId(storyId)) {
        const viewers = markVirtualStoryViewed(storyId, userId);
        invalidateCacheByPrefix(`story:home:groups:${String(userId)}:`);
        io.in(roomName).emit('story:viewed', { storyId, viewers });
        return;
      }
      // Cập nhật view nguyên tử
      const viewers = await viewStory(storyId, userId);
      if (!viewers) return;
      invalidateCacheByPrefix(`story:home:groups:${String(userId)}:`);
      // Emit tới tất cả client trong room story
      io.in(roomName).emit('story:viewed', {
        storyId,
        viewers
      });
    } catch (error) {
      socket.emit('story:error', { message: 'Không thể cập nhật view story' });
    }
  });
}
