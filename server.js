import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import sharp from 'sharp';
import fs from 'fs';
import net from 'net';
import { downloadRemoteImage, RemoteImageError } from './lib/remote-image.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const port = process.env.PORT || 4000;

const uploadDir = path.join(__dirname, 'uploads');
const outputDir = path.join(__dirname, 'outputs');

fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(outputDir, { recursive: true });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'client', 'dist')));
app.use('/uploads', express.static(uploadDir));
app.use('/outputs', express.static(outputDir));

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) => {
    cb(null, `${Date.now()}-${file.originalname}`);
  }
});

const upload = multer({ storage, limits: { fileSize: 25 * 1024 * 1024 } });

const enhanceImage = async (inputPath, outputPath, mode) => {
  let image = sharp(inputPath);
  image = image.png();

  if (mode === 'standard') {
    image = image.sharpen(1, 1, 0.03);
  } else if (mode === 'high') {
    image = image.sharpen(2, 1.5, 0.05).modulate({ brightness: 1.05, saturation: 1.05 });
  }

  await image.toFile(outputPath);
};

const resizeImage = async (input, outputPath, width, height, rotation, resizeMode, mode, format) => {
  let source = sharp(input, { failOn: 'none' });

  if (rotation && [90, 180, 270].includes(rotation)) {
    source = source.rotate(rotation);
  }

  if (width || height) {
    const fit = width && height ? resizeMode : 'inside';

    if (fit === 'contain') {
      const [containedBuffer, backgroundBuffer] = await Promise.all([
        source.clone().resize(width || null, height || null, {
          fit: 'contain',
          withoutEnlargement: false,
          background: { r: 0, g: 0, b: 0, alpha: 0 },
          kernel: sharp.kernel.lanczos3
        }).toBuffer(),
        source.clone().resize(width || null, height || null, {
          fit: 'cover',
          position: 'center',
          withoutEnlargement: false,
          kernel: sharp.kernel.lanczos3
        }).blur(18).modulate({ brightness: 0.75, saturation: 1 }).toBuffer()
      ]);

      let composer = sharp(backgroundBuffer).composite([{ input: containedBuffer, gravity: 'center' }]);
      if (format === 'jpeg') {
        composer = composer.jpeg({ quality: 90 });
      } else if (format === 'webp') {
        composer = composer.webp({ quality: 92 });
      } else {
        composer = composer.png({ compressionLevel: 6, adaptiveFiltering: true });
      }

      await composer.toFile(outputPath);
      return;
    }

    const background = format === 'jpeg'
      ? { r: 255, g: 255, b: 255, alpha: 1 }
      : { r: 0, g: 0, b: 0, alpha: 0 };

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

  await source.toFile(outputPath);
};

app.post('/api/convert', upload.single('image_file'), async (req, res) => {
  try {
    const { image_url, width, height, rotation, resize_mode, enhance, output_format } = req.body;
    const file = req.file;
    let source;
    let originalUrl;

    if (file) {
      source = file.path;
    } else if (image_url) {
      const remoteImage = await downloadRemoteImage(image_url);
      source = remoteImage.buffer;
      originalUrl = remoteImage.sourceUrl;
    } else {
      return res.status(400).json({ error: 'Informe um URL ou envie um arquivo.' });
    }

    const originalMetadata = await sharp(source, { failOn: 'none' }).metadata();

    const requestedWidth = width ? parseInt(width, 10) : null;
    const requestedHeight = height ? parseInt(height, 10) : null;
    const requestedRotation = rotation ? parseInt(rotation, 10) : 0;
    const requestedResizeMode = resize_mode || 'contain';

    if (width && (isNaN(requestedWidth) || requestedWidth <= 0)) {
      return res.status(400).json({ error: 'Largura inválida. Informe um número maior que zero.' });
    }

    if (height && (isNaN(requestedHeight) || requestedHeight <= 0)) {
      return res.status(400).json({ error: 'Altura inválida. Informe um número maior que zero.' });
    }

    if (requestedWidth && requestedWidth > 3840) {
      return res.status(400).json({ error: 'Largura máxima permitida é 3840px.' });
    }

    if (requestedHeight && requestedHeight > 2160) {
      return res.status(400).json({ error: 'Altura máxima permitida é 2160px.' });
    }

    const validRotations = [0, 90, 180, 270];
    if (!validRotations.includes(requestedRotation)) {
      return res.status(400).json({ error: 'Rotação inválida. Use 0, 90, 180 ou 270.' });
    }

    const validResizeModes = ['contain', 'cover'];
    if (!validResizeModes.includes(requestedResizeMode)) {
      return res.status(400).json({ error: 'Modo de redimensionamento inválido.' });
    }

    const format = (output_format || 'png').toLowerCase();
    const allowedFormats = ['png', 'jpeg', 'webp'];
    if (!allowedFormats.includes(format)) {
      return res.status(400).json({ error: 'Formato de saída inválido. Use png, jpeg ou webp.' });
    }

    const extension = format === 'jpeg' ? 'jpg' : format;
    const filename = `${Date.now()}-converted.${extension}`;
    const outputPath = path.join(outputDir, filename);
    await resizeImage(source, outputPath, requestedWidth, requestedHeight, requestedRotation, requestedResizeMode, enhance || 'none', format);

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const resultUrl = `${baseUrl}/outputs/${filename}`;
    const originalUrlResponse = file ? `${baseUrl}/uploads/${path.basename(source)}` : originalUrl;

    res.json({
      url: resultUrl,
      originalUrl: originalUrlResponse,
      originalWidth: originalMetadata.width || null,
      originalHeight: originalMetadata.height || null,
      enhance: enhance || 'none',
      outputFormat: format
    });
  } catch (error) {
    console.error(error);
    res.status(error instanceof RemoteImageError ? error.status : 500).json({
      error: error instanceof RemoteImageError ? error.message : 'Erro ao processar a imagem.'
    });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'client', 'dist', 'index.html'));
});

const findAvailablePort = async (startingPort) => {
  let currentPort = startingPort;
  while (currentPort < startingPort + 10) {
    const canUse = await new Promise((resolve) => {
      const server = net.createServer();
      server.once('error', () => {
        resolve(false);
      });
      server.once('listening', () => {
        server.close(() => resolve(true));
      });
      server.listen(currentPort, '0.0.0.0');
    });

    if (canUse) {
      return currentPort;
    }
    currentPort += 1;
  }
  throw new Error(`Nenhuma porta disponível entre ${startingPort} e ${startingPort + 9}`);
};

const requestedPort = process.env.PORT ? parseInt(process.env.PORT, 10) : 4000;
const portToUse = await findAvailablePort(requestedPort);
if (portToUse !== requestedPort) {
  console.warn(`Porta ${requestedPort} ocupada. Usando porta ${portToUse} em seu lugar.`);
}

app.listen(portToUse, () => {
  console.log(`Server listening on http://localhost:${portToUse}`);
});
