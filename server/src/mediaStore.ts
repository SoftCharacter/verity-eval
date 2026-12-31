import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';
import type { Request, Response } from 'express';
import { execRun, queryOne } from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MEDIA_DIR = path.resolve(__dirname, '../../data/media');
export const ASSETS_DIR = path.resolve(__dirname, '../assets');
const MAX_MEDIA_BYTES = 100 * 1024 * 1024; // 100 MB per asset safety limit

fs.mkdirSync(MEDIA_DIR, { recursive: true });

export interface CachedMediaAsset {
  id: string;
  url: string;
  modality: 'image' | 'video' | 'audio';
  mimeType: string;
  filename: string;
  sizeBytes: number;
  sourceUrl: string;
}

export function extFromMime(mime: string, fallbackModality: 'image' | 'video' | 'audio'): string {
  const m = mime.toLowerCase();
  if (m.includes('png')) return '.png';
  if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
  if (m.includes('webp')) return '.webp';
  if (m.includes('gif')) return '.gif';
  if (m.includes('svg')) return '.svg';
  if (m.includes('webm')) return '.webm';
  if (m.includes('mp4')) return '.mp4';
  if (m.includes('ogg')) return '.ogg';
  if (m.includes('mpeg') || m.includes('mp3')) return '.mp3';
  if (m.includes('wav')) return '.wav';
  if (fallbackModality === 'video') return '.mp4';
  if (fallbackModality === 'audio') return '.mp3';
  return '.png';
}

function mimeFromExt(urlOrName: string, fallbackModality: 'image' | 'video' | 'audio'): string {
  const clean = urlOrName.split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.gif')) return 'image/gif';
  if (clean.endsWith('.svg')) return 'image/svg+xml';
  if (clean.endsWith('.webm')) return 'video/webm';
  if (clean.endsWith('.mp4') || clean.endsWith('.m4v')) return 'video/mp4';
  if (clean.endsWith('.mov')) return 'video/quicktime';
  if (clean.endsWith('.mp3')) return 'audio/mpeg';
  if (clean.endsWith('.wav')) return 'audio/wav';
  if (clean.endsWith('.ogg')) return 'audio/ogg';
  if (fallbackModality === 'video') return 'video/mp4';
  if (fallbackModality === 'audio') return 'audio/mpeg';
  return 'image/png';
}

export function inferModalityFromValue(val: string, declared?: string): 'text' | 'image' | 'video' | 'audio' {
  if (declared && ['image', 'video', 'audio'].includes(declared)) {
    return declared as 'image' | 'video' | 'audio';
  }
  const s = (val || '').trim();
  if (/^data:image\//i.test(s)) return 'image';
  if (/^data:video\//i.test(s)) return 'video';
  if (/^data:audio\//i.test(s)) return 'audio';
  if (/^(https?:\/\/|\/sandbox\/|\/api\/v1\/media\/)/i.test(s)) {
    const clean = s.split('?')[0].toLowerCase();
    if (/\.(png|jpe?g|webp|gif|bmp|svg)$/.test(clean)) return 'image';
    if (/\.(mp4|webm|mov|m4v|ogv)$/.test(clean)) return 'video';
    if (/\.(mp3|wav|ogg|m4a|aac|flac)$/.test(clean)) return 'audio';
  }
  return 'text';
}

export function saveBufferAsMediaAsset(opts: {
  buffer: Buffer;
  mimeType: string;
  modality: 'image' | 'video' | 'audio';
  taskId?: string;
  resultId?: string;
  fieldName?: string;
  sourceUrl?: string;
  filenameHint?: string;
}): CachedMediaAsset | null {
  if (!opts.buffer || opts.buffer.length === 0 || opts.buffer.length > MAX_MEDIA_BYTES) {
    return null;
  }
  const id = uuidv4();
  const ext = extFromMime(opts.mimeType, opts.modality);
  const filename = opts.filenameHint || `${opts.modality}_${id.slice(0, 8)}${ext}`;
  const diskName = `${id}${ext}`;
  const localPath = path.join(MEDIA_DIR, diskName);
  fs.writeFileSync(localPath, opts.buffer);

  execRun(
    `INSERT INTO media_assets (id, task_id, result_id, field_name, modality, mime_type, filename, size_bytes, source_url, local_path, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    opts.taskId || '',
    opts.resultId || '',
    opts.fieldName || 'answer',
    opts.modality,
    opts.mimeType,
    filename,
    opts.buffer.length,
    opts.sourceUrl || '',
    localPath,
    new Date().toISOString()
  );

  return {
    id,
    url: `/api/v1/media/${id}`,
    modality: opts.modality,
    mimeType: opts.mimeType,
    filename,
    sizeBytes: opts.buffer.length,
    sourceUrl: opts.sourceUrl || '',
  };
}

/**
 * Ingests a remote URL, data URI, raw base64, or built-in asset into data/media/
 * so the frontend always gets a same-origin, non-expiring, Range-capable URL.
 */
export async function cacheMediaValue(opts: {
  value: string;
  modality: 'image' | 'video' | 'audio';
  taskId?: string;
  resultId?: string;
  fieldName?: string;
}): Promise<CachedMediaAsset | null> {
  const raw = (opts.value || '').trim();
  if (!raw) return null;

  // Already a cached local media URL
  const existingMatch = raw.match(/^\/api\/v1\/media\/([a-zA-Z0-9-]+)$/);
  if (existingMatch) {
    const rec = queryOne<any>('SELECT * FROM media_assets WHERE id = ?', existingMatch[1]);
    if (rec && fs.existsSync(rec.local_path)) {
      return {
        id: rec.id,
        url: `/api/v1/media/${rec.id}`,
        modality: rec.modality,
        mimeType: rec.mime_type,
        filename: rec.filename,
        sizeBytes: rec.size_bytes,
        sourceUrl: rec.source_url,
      };
    }
  }

  // Case 1: Data URI (data:image/png;base64,...)
  const dataUri = raw.match(/^data:([^;]+);base64,(.+)$/s);
  if (dataUri) {
    const mimeType = dataUri[1];
    const buf = Buffer.from(dataUri[2].replace(/\s+/g, ''), 'base64');
    return saveBufferAsMediaAsset({
      buffer: buf,
      mimeType,
      modality: opts.modality,
      taskId: opts.taskId,
      resultId: opts.resultId,
      fieldName: opts.fieldName,
      sourceUrl: 'data:base64',
    });
  }

  // Case 2: Raw Base64 payload (e.g. OpenAI b64_json when modality is image/video/audio)
  if (!/^https?:\/\//i.test(raw) && !raw.startsWith('/') && raw.length > 256 && /^[A-Za-z0-9+/=\r\n]+$/.test(raw.slice(0, 512))) {
    try {
      const buf = Buffer.from(raw.replace(/\s+/g, ''), 'base64');
      if (buf.length > 64) {
        let mimeType = mimeFromExt('', opts.modality);
        if (buf[0] === 0x89 && buf[1] === 0x50) mimeType = 'image/png';
        else if (buf[0] === 0xff && buf[1] === 0xd8) mimeType = 'image/jpeg';
        else if (buf[0] === 0x1a && buf[1] === 0x45) mimeType = 'video/webm';
        return saveBufferAsMediaAsset({
          buffer: buf,
          mimeType,
          modality: opts.modality,
          taskId: opts.taskId,
          resultId: opts.resultId,
          fieldName: opts.fieldName,
          sourceUrl: 'raw:base64',
        });
      }
    } catch {
      return null;
    }
  }

  // Case 3: Built-in local sandbox asset path (/sandbox/assets/...)
  if (raw.startsWith('/sandbox/assets/')) {
    const fname = path.basename(raw);
    const full = path.join(ASSETS_DIR, fname);
    if (fs.existsSync(full)) {
      const buf = fs.readFileSync(full);
      return saveBufferAsMediaAsset({
        buffer: buf,
        mimeType: mimeFromExt(fname, opts.modality),
        modality: opts.modality,
        taskId: opts.taskId,
        resultId: opts.resultId,
        fieldName: opts.fieldName,
        sourceUrl: raw,
        filenameHint: fname,
      });
    }
  }

  // Case 4: Remote HTTP/HTTPS URL -> download & cache locally with 100MB safety limit
  if (/^https?:\/\//i.test(raw)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const resp = await fetch(raw, { signal: controller.signal });
      if (!resp.ok) return null;
      const contentLen = Number(resp.headers.get('content-length') || 0);
      if (contentLen > MAX_MEDIA_BYTES) return null;
      const arr = await resp.arrayBuffer();
      const buf = Buffer.from(arr);
      if (buf.length > MAX_MEDIA_BYTES) return null;
      const ct = resp.headers.get('content-type') || mimeFromExt(raw, opts.modality);
      const urlName = path.basename(raw.split('?')[0]) || undefined;
      return saveBufferAsMediaAsset({
        buffer: buf,
        mimeType: ct.split(';')[0].trim(),
        modality: opts.modality,
        taskId: opts.taskId,
        resultId: opts.resultId,
        fieldName: opts.fieldName,
        sourceUrl: raw,
        filenameHint: urlName,
      });
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return null;
}

/**
 * Scans a text/markdown response for inline `data:(image|video|audio)/...;base64,...` payloads,
 * decodes & persists every media asset locally into data/media/, replaces the inline base64 blob
 * with its clean `/api/v1/media/<id>` reference, and returns both the cleaned text and extracted assets.
 */
export function extractAndPersistInlineDataUris(
  text: string,
  opts?: { taskId?: string; resultId?: string; fieldPrefix?: string }
): { cleanedText: string; assets: CachedMediaAsset[] } {
  if (!text || !/data:(image|video|audio)\//i.test(text)) {
    return { cleanedText: text, assets: [] };
  }

  const assets: CachedMediaAsset[] = [];
  const regex = /data:(image|video|audio)\/([a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]{64,})/gi;
  let seq = 0;

  const cleanedText = text.replace(regex, (fullMatch, modRaw: string, subType: string, b64: string) => {
    const modality = modRaw.toLowerCase() as 'image' | 'video' | 'audio';
    const mimeType = `${modality}/${subType.toLowerCase()}`;
    try {
      const buf = Buffer.from(b64.replace(/\s+/g, ''), 'base64');
      if (buf.length === 0 || buf.length > MAX_MEDIA_BYTES) return fullMatch;
      seq++;
      const saved = saveBufferAsMediaAsset({
        buffer: buf,
        mimeType,
        modality,
        taskId: opts?.taskId,
        resultId: opts?.resultId,
        fieldName: `${opts?.fieldPrefix || 'inline'}_${modality}_${seq}`,
        sourceUrl: 'inline:data-uri',
      });
      if (!saved) return fullMatch;
      assets.push(saved);
      return saved.url;
    } catch {
      return fullMatch;
    }
  });

  return { cleanedText, assets };
}

export interface ResolvedLocalMedia {
  localPath?: string;
  buffer?: Buffer;
  modality: 'image' | 'video' | 'audio';
  mimeType: string;
  ext: string;
  sizeBytes: number;
  filename: string;
}

/**
 * Resolves a local media URL (`/api/v1/media/:id`, `/sandbox/assets/:name`, or inline `data:...;base64,...`)
 * to an actual readable disk file or decoded Buffer for lossless ZIP report packaging.
 */
export function resolveLocalMediaAsset(
  urlOrValue: string,
  hintModality?: 'image' | 'video' | 'audio'
): ResolvedLocalMedia | null {
  const raw = (urlOrValue || '').trim();
  if (!raw) return null;

  // 1. /api/v1/media/:id (or full http://.../api/v1/media/:id)
  const mediaMatch = raw.match(/\/api\/v1\/media\/([a-zA-Z0-9-]+)(?:$|\?)/);
  if (mediaMatch) {
    const rec = queryOne<any>('SELECT * FROM media_assets WHERE id = ?', mediaMatch[1]);
    if (rec && rec.local_path && fs.existsSync(rec.local_path)) {
      const mod = (['image', 'video', 'audio'].includes(rec.modality) ? rec.modality : hintModality || 'image') as 'image' | 'video' | 'audio';
      const ext = path.extname(rec.local_path) || extFromMime(rec.mime_type || '', mod);
      return {
        localPath: rec.local_path,
        modality: mod,
        mimeType: rec.mime_type || mimeFromExt(rec.local_path, mod),
        ext,
        sizeBytes: Number(rec.size_bytes) || fs.statSync(rec.local_path).size,
        filename: rec.filename || path.basename(rec.local_path),
      };
    }
  }

  // 2. /sandbox/assets/:name (or full http://.../sandbox/assets/:name)
  const sandboxMatch = raw.match(/\/sandbox\/assets\/([^?#\s]+)/);
  if (sandboxMatch) {
    const safeName = path.basename(sandboxMatch[1]);
    const full = path.join(ASSETS_DIR, safeName);
    if (fs.existsSync(full)) {
      const mod = hintModality || (inferModalityFromValue(raw) === 'text' ? 'image' : (inferModalityFromValue(raw) as 'image' | 'video' | 'audio'));
      const mimeType = mimeFromExt(safeName, mod);
      return {
        localPath: full,
        modality: mod,
        mimeType,
        ext: path.extname(safeName) || extFromMime(mimeType, mod),
        sizeBytes: fs.statSync(full).size,
        filename: safeName,
      };
    }
  }

  // 3. Inline data URI fallback (decode directly on export if any legacy row still holds base64)
  const dataUri = raw.match(/^data:(image|video|audio)\/([a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/i);
  if (dataUri) {
    const mod = dataUri[1].toLowerCase() as 'image' | 'video' | 'audio';
    const mimeType = `${mod}/${dataUri[2].toLowerCase()}`;
    const buf = Buffer.from(dataUri[3].replace(/\s+/g, ''), 'base64');
    if (buf.length > 0 && buf.length <= MAX_MEDIA_BYTES) {
      const ext = extFromMime(mimeType, mod);
      return {
        buffer: buf,
        modality: mod,
        mimeType,
        ext,
        sizeBytes: buf.length,
        filename: `inline_${mod}${ext}`,
      };
    }
  }

  return null;
}

/**
 * Serves a cached media asset with full RFC 7233 HTTP Range (206 Partial Content) support
 * so HTML5 <video> seeking, scrubbing, and same-origin <canvas> frame capture work flawlessly.
 */
export function streamMediaAsset(req: Request, res: Response, assetId: string) {
  const asset = queryOne<any>('SELECT * FROM media_assets WHERE id = ?', assetId);
  if (!asset || !fs.existsSync(asset.local_path)) {
    return res.status(404).json({ error: '媒体资源不存在或已被清理' });
  }
  const stat = fs.statSync(asset.local_path);
  const fileSize = stat.size;
  const range = req.headers.range;

  res.setHeader('Content-Type', asset.mime_type || 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(asset.filename || 'media')}`);

  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (!match) return res.status(416).end();
    const start = match[1] ? parseInt(match[1], 10) : 0;
    const end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
    if (start >= fileSize || end >= fileSize || start > end) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      return res.status(416).end();
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(asset.local_path, { start, end }).pipe(res);
  } else {
    res.status(200);
    res.setHeader('Content-Length', String(fileSize));
    fs.createReadStream(asset.local_path).pipe(res);
  }
}
