import StoryMusic from '../models/storyMusic.model.js';
import { uploadAudio } from '../utils/mediaUpload.js';

// Upload music (upload file lên Cloudinary music)
export const uploadMusic = async (req, res) => {
  try {
    const { singer, nameMusic, image, duration } = req.body;
    if (!singer || !nameMusic || !image) {
      return res.status(400).json({ success: false, message: 'Thiếu thông tin nhạc (singer, nameMusic, image)' });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Thiếu file nhạc (media)' });
    }
    const musicFile = req.file;
    // Audio goes to R2 (ImageKit is for images only)
    const uploadResult = await uploadAudio(musicFile.path, 'story-music');
    // Lưu vào DB
    const newMusic = await StoryMusic.create({
      author: singer,
      nameMusic,
      image,
      media: uploadResult.secure_url,
      mediaPublicId: uploadResult.publicId,
      mediaProvider: uploadResult.provider,
      mediaStorageKey: uploadResult.storageKey,
      duration: duration || uploadResult.duration || null
    });
    res.status(201).json({ success: true, music: newMusic });
  } catch (error) {
    console.error('Lỗi uploadMusic:', error);
    res.status(500).json({ success: false, message: 'Lỗi server khi upload nhạc' });
  }
};

