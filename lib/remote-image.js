const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_PAGE_BYTES = 1 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 12_000;

const requestHeaders = {
  accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
  'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8',
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
};

export class RemoteImageError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.name = 'RemoteImageError';
    this.status = status;
  }
}

const getAttribute = (tag, name) => {
  const expression = new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1|\\b${name}\\s*=\\s*([^\\s>]+)`, 'i');
  const match = tag.match(expression);
  return match ? (match[2] || match[3] || '').trim() : '';
};

const normalizeUrl = (value) => {
  const rawValue = String(value || '').trim();
  if (!rawValue) {
    throw new RemoteImageError('Informe um URL de imagem válido.', 400);
  }

  let url;
  try {
    url = new URL(/^https?:\/\//i.test(rawValue) ? rawValue : `https://${rawValue}`);
  } catch {
    throw new RemoteImageError('Informe um URL válido.', 400);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new RemoteImageError('Use um URL que comece com http:// ou https://.', 400);
  }
  return url;
};

const getGoogleDriveDownloadUrl = (url) => {
  if (!/(^|\.)drive\.google\.com$/i.test(url.hostname)) {
    return url;
  }

  const idFromPath = url.pathname.match(/\/file\/d\/([^/]+)/)?.[1];
  const id = idFromPath || url.searchParams.get('id');
  if (!id) {
    return url;
  }

  return new URL(`https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`);
};

const isPinterestUrl = (url) => (
  url.hostname === 'pin.it'
  || url.hostname.endsWith('.pin.it')
  || url.hostname === 'pinterest.com'
  || url.hostname.endsWith('.pinterest.com')
);

const isHtml = (contentType, buffer) => {
  if (/text\/html|application\/xhtml\+xml/i.test(contentType || '')) {
    return true;
  }
  return /^\s*<!doctype html|^\s*<html[\s>]/i.test(buffer.subarray(0, 512).toString('utf8'));
};

const extractSocialImageUrl = (html, pageUrl) => {
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  const acceptedNames = new Set(['og:image', 'og:image:secure_url', 'twitter:image', 'twitter:image:src']);

  for (const tag of metaTags) {
    const name = (getAttribute(tag, 'property') || getAttribute(tag, 'name')).toLowerCase();
    const content = getAttribute(tag, 'content');
    if (acceptedNames.has(name) && content) {
      try {
        return new URL(content, pageUrl);
      } catch {
        // Continue looking for another valid metadata entry.
      }
    }
  }

  return null;
};

const readBuffer = async (response, maxBytes) => {
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new RemoteImageError('A imagem excede o limite de 25 MB.', 413);
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new RemoteImageError('A imagem excede o limite de 25 MB.', 413);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};

const fetchResource = async (url, maxBytes, referer) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: referer ? { ...requestHeaders, referer } : requestHeaders,
      redirect: 'follow',
      signal: controller.signal
    });
    if (!response.ok) {
      throw new RemoteImageError(`O servidor da imagem respondeu com erro ${response.status}.`);
    }
    const contentType = response.headers.get('content-type') || '';
    return {
      buffer: await readBuffer(response, /text\/html|application\/xhtml\+xml/i.test(contentType) ? Math.min(maxBytes, MAX_PAGE_BYTES) : maxBytes),
      contentType,
      url: response.url || url.toString()
    };
  } catch (error) {
    if (error instanceof RemoteImageError) {
      throw error;
    }
    if (error.name === 'AbortError') {
      throw new RemoteImageError('O download da imagem demorou demais. Tente outro URL.', 504);
    }
    throw new RemoteImageError('Não foi possível baixar a imagem deste URL.');
  } finally {
    clearTimeout(timeout);
  }
};

const downloadPinterestImage = async (pinUrl) => {
  const oembedUrl = new URL('https://www.pinterest.com/oembed.json');
  oembedUrl.searchParams.set('url', pinUrl.toString());

  const oembed = await fetchResource(oembedUrl, MAX_PAGE_BYTES);
  let thumbnailUrl;
  try {
    thumbnailUrl = JSON.parse(oembed.buffer.toString('utf8')).thumbnail_url;
  } catch {
    throw new RemoteImageError('O Pinterest não retornou uma imagem para este Pin.');
  }

  if (!thumbnailUrl) {
    throw new RemoteImageError('Este Pin não possui uma imagem pública disponível.');
  }

  const thumbnail = new URL(thumbnailUrl);
  const original = new URL(thumbnail);
  original.pathname = original.pathname.replace(/^\/\d+x\//, '/originals/');

  try {
    const image = await fetchResource(original, MAX_IMAGE_BYTES, pinUrl.toString());
    return { buffer: image.buffer, sourceUrl: image.url };
  } catch {
    const image = await fetchResource(thumbnail, MAX_IMAGE_BYTES, pinUrl.toString());
    return { buffer: image.buffer, sourceUrl: image.url };
  }
};

export const downloadRemoteImage = async (value) => {
  const normalizedUrl = normalizeUrl(value);
  if (isPinterestUrl(normalizedUrl)) {
    return downloadPinterestImage(normalizedUrl);
  }

  const initialUrl = getGoogleDriveDownloadUrl(normalizedUrl);
  const resource = await fetchResource(initialUrl, MAX_IMAGE_BYTES);

  if (!isHtml(resource.contentType, resource.buffer)) {
    return { buffer: resource.buffer, sourceUrl: resource.url };
  }

  const imageUrl = extractSocialImageUrl(resource.buffer.toString('utf8'), resource.url);
  if (!imageUrl) {
    throw new RemoteImageError('Este link aponta para uma página sem imagem pública. Use o link direto da imagem ou uma página com prévia compartilhável.');
  }

  const image = await fetchResource(imageUrl, MAX_IMAGE_BYTES, resource.url);
  if (isHtml(image.contentType, image.buffer)) {
    throw new RemoteImageError('O URL encontrado na página não é uma imagem válida.');
  }
  return { buffer: image.buffer, sourceUrl: image.url };
};
