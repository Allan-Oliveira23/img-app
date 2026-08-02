import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import sharp from 'sharp';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadDir = path.join(__dirname, '..', 'uploads');
const outputDir = path.join(__dirname, '..', 'outputs');

fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(outputDir, { recursive: true });

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) => {
    cb(null, `${Date.now()}-${file.originalname}`);
  }
});

const upload = multer({ storage });

const resizeImage = async (inputPath, outputPath, width, height, rotation, resizeMode, mode, format) => {
  let source = sharp(inputPath);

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
    source = source.png({ quality: 100, compressionLevel: 9 });
  }

  await source.toFile(outputPath);
};

const app = express();
app.use(cors());
app.use(express.json());

app.post('/api/convert', upload.single('image_file'), async (req, res) => {
  try {
    const { image_url, width, height, rotation, resize_mode, enhance, output_format } = req.body;
    const file = req.file;
    let sourcePath;

    if (file) {
      sourcePath = file.path;
    } else if (image_url) {
      const response = await fetch(image_url);
      if (!response.ok) {
        return res.status(422).json({ error: 'Não foi possível baixar a imagem.' });
      }
      const buffer = await response.arrayBuffer();
      const tmpPath = path.join(uploadDir, `${Date.now()}-remote.png`);
      fs.writeFileSync(tmpPath, Buffer.from(buffer));
      sourcePath = tmpPath;
    } else {
      return res.status(400).json({ error: 'Informe um URL ou envie um arquivo.' });
    }

    const requestedWidth = width ? parseInt(width, 10) : null;
    const requestedHeight = height ? parseInt(height, 10) : null;
    const requestedRotation = rotation ? parseInt(rotation, 10) : 0;
    const requestedResizeMode = resize_mode || 'contain';
    const format = (output_format || 'png').toLowerCase();
    const extension = format === 'jpeg' ? 'jpg' : format;
    const filename = `${Date.now()}-converted.${extension}`;
    const outputPath = path.join(outputDir, filename);

    await resizeImage(sourcePath, outputPath, requestedWidth, requestedHeight, requestedRotation, requestedResizeMode, enhance || 'none', format);

    return res.status(200).json({
      url: `/outputs/${filename}`,
      originalUrl: file ? `/uploads/${path.basename(sourcePath)}` : image_url,
      enhance: enhance || 'none',
      outputFormat: format
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: 'Erro ao processar a imagem.' });
  }
});

export default app;
