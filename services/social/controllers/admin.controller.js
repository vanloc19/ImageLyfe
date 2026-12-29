import { StoryMusic } from '@imagelyfe/db';
import { resolveAssets, attachAssets, uploadAudio } from '@imagelyfe/media';

// Upload music (upload file lên Cloudinary music)
export const uploadMusic = async (req, res) => {
  try {
    const { singer, nameMusic, image, duration } = req.body;
    if (!singer || !nameMusic || !image) {
      return res.status(400).json({ success: false, message: 'Thiếu thông tin nhạc (singer, nameMusic, image)' });
    }
    const uploader = String(req.user._id);
    const verified = req.body.assets && await resolveAssets(uploader,'music',req.body);
    const identity = verified ? {uploader,clientRequestId:req.body.clientRequestId} : {};
    if (verified) {
      const music = await StoryMusic.findOne(identity);
      if (music) return res.json({success:true,music});
    }
    if (!verified && !req.file) {
      return res.status(400).json({ success: false, message: 'Thiếu file nhạc (media)' });
    }
    const musicFile = req.file;
    // Audio goes to R2 (ImageKit is for images only)
    const uploadResult = verified?.[0] || await uploadAudio(musicFile.path, 'story-music');
    // Lưu vào DB
    const newMusic = await StoryMusic.create({
      ...identity,
      author: singer,
      nameMusic,
      image,
      media: uploadResult.secure_url,
      mediaPublicId: uploadResult.publicId,
      mediaProvider: uploadResult.provider,
      mediaStorageKey: uploadResult.storageKey,
      duration: duration || uploadResult.duration || null
    });
    if (verified) await attachAssets(uploader,identity.clientRequestId,[req.body.assets[0].assetId]);
    res.status(201).json({ success: true, music: newMusic });
  } catch (error) {
    if (error.uploadStatus) return res.status(error.uploadStatus).json({success:false,message:error.message});
    console.error('Lỗi uploadMusic:', error.name);
    res.status(500).json({ success: false, message: 'Lỗi server khi upload nhạc' });
  }
};

