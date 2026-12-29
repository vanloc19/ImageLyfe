import express from 'express';
import fs from 'node:fs/promises';
import { verifyToken } from '@imagelyfe/common';
import { upload, acceptLegacy } from '@imagelyfe/media';
import {
  listGroups,
  createGroup,
  getGroup,
  renameGroup,
  addGroupMembers,
  removeGroupMember,
  leaveGroup,
  toggleGroupMute,
  recallGroupMessage,
  deleteGroupMessageForMe,
  getGroupMessages,
  sendGroupMessage,
  markGroupRead,
  authorizeGroup,
  startGroupCall,
  activeGroupCall,
  inviteGroupCall,
  getGroupCallSfuToken,
  promoteDirectCall,
} from '../controllers/group.controller.js';

const router = express.Router();
router.use(verifyToken);
router.get('/', listGroups);
router.post('/', createGroup);
router.post('/calls/promote', promoteDirectCall);
router.get('/:groupId', getGroup);
router.patch('/:groupId', renameGroup);
router.patch('/:groupId/mute', toggleGroupMute);
router.post('/:groupId/leave', leaveGroup);
router.post('/:groupId/members', addGroupMembers);
router.delete('/:groupId/members/:memberId', removeGroupMember);
router.get('/:groupId/messages', getGroupMessages);
router.post('/:groupId/messages', authorizeGroup, acceptLegacy, (req, res, next) => {
  upload.single('file')(req, res, async error => {
    if (!error) return next();
    if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
    res.status(400).json({ message: 'Tệp không hợp lệ hoặc vượt giới hạn dung lượng' });
  });
}, sendGroupMessage);
router.post('/:groupId/messages/:messageId/recall', recallGroupMessage);
router.delete('/:groupId/messages/:messageId/me', deleteGroupMessageForMe);
router.post('/:groupId/read', markGroupRead);
router.post('/:groupId/calls', startGroupCall);
router.get('/:groupId/calls/active', activeGroupCall);
router.post('/:groupId/calls/:callId/invitations', inviteGroupCall);
router.post('/:groupId/calls/:callId/sfu-token', getGroupCallSfuToken);
export default router;
