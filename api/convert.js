import multer from 'multer';
import sharp from 'sharp';
import { downloadRemoteImage, RemoteImageError } from '../lib/remote-image.js';

const storage = multer.memoryStorage();
const upload = multer({ storage, limits: { fileSize: 25 * 1024 * 1024 } });

const resizeImage = async (inputBuffer, width, height, rotation, resizeMode, mode, format) => {
  let source = sharp(inputBuffer, { failOn: 'none' });

  if (rotation && [90, 180, 270].includes(rotation)) {
    source = source.rotate(rotation);
  }

  if (width || height) {
    const fit = width && height ? resizeMode : 'inside';
    const background = format === 'jpeg' ? { r: 255, g: 255, b: 255, alpha: 1 } : { r: 0, g: 0, b: 0, alpha: 0 };

    source = source.resize(width || null, height || null, {
      fit,
      position: 'center',
      withoutEnlargement: false,
      background,
      kernel: sharp.kernel.lanczos3
    });
  }

  if (mode && mode !== 'none') {
    if (mode === 'standard') {
      source = source.sharpen(1, 1, 0.03);
    } else if (mode === 'high') {
      source = source.sharpen(2, 1.5, 0.05).modulate({ brightness: 1.05, saturation: 1.05 });
    }
  }

  if (format === 'jpeg') {
    source = source.jpeg({ quality: 90 });
  } else if (format === 'webp') {
    source = source.webp({ quality: 92 });
  } else {
    source = source.png({ compressionLevel: 6, adaptiveFiltering: true });
  }

  return source.toBuffer();
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  upload.single('image_file')(req, res, async (uploadError) => {
    if (uploadError) {
      console.error(uploadError);
      return res.status(500).json({ error: 'Erro ao processar o upload.' });
    }

    try {
      const { image_url, width, height, rotation, resize_mode, enhance, output_format } = req.body;
      const file = req.file;
      let inputBuffer;
      let originalUrl;

      if (file) {
        inputBuffer = file.buffer;
      } else if (image_url) {
        const remoteImage = await downloadRemoteImage(image_url);
        inputBuffer = remoteImage.buffer;
        originalUrl = remoteImage.sourceUrl;
      } else {
        return res.status(400).json({ error: 'Informe um URL ou envie um arquivo.' });
      }

      const originalMetadata = await sharp(inputBuffer, { failOn: 'none' }).metadata();

      const requestedWidth = width ? parseInt(width, 10) : null;
      const requestedHeight = height ? parseInt(height, 10) : null;
      const requestedRotation = rotation ? parseInt(rotation, 10) : 0;
      const requestedResizeMode = resize_mode || 'contain';
      const format = (output_format || 'png').toLowerCase();
      const mimeType = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
      const buffer = await resizeImage(inputBuffer, requestedWidth, requestedHeight, requestedRotation, requestedResizeMode, enhance || 'none', format);
      const encoded = buffer.toString('base64');
      const dataUrl = `data:${mimeType};base64,${encoded}`;

      return res.status(200).json({
        url: dataUrl,
        originalUrl: originalUrl || null,
        originalWidth: originalMetadata.width || null,
        originalHeight: originalMetadata.height || null,
        enhance: enhance || 'none',
        outputFormat: format
      });
    } catch (error) {
      console.error(error);
      return res.status(error instanceof RemoteImageError ? error.status : 500).json({
        error: error instanceof RemoteImageError ? error.message : 'Erro ao processar a imagem.'
      });
    }
  });
}
