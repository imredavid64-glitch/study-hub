/**
 * Image / file storage. Blobs live in IndexedDB ('blobs' collection); features
 * reference them by id and resolve to object URLs on demand.
 */
import { db } from './db.js';
import { uid } from './util.js';

interface StoredBlob {
  blob: Blob;
  name: string;
  type: string;
  createdAt: number;
}

const urlCache = new Map<string, string>();

/** Downscale big photos so a library of images doesn't blow the storage quota. */
async function downscale(file: Blob, maxDim: number, quality: number): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml' || file.type === 'image/gif') return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 400_000) {
      bmp.close();
      return file;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const out = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/webp', quality));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

export const media = {
  /** Store a file/blob (images are downscaled). Resolves to the blob id. */
  async save(file: Blob, name = 'file', opts: { maxDim?: number; quality?: number } = {}): Promise<string> {
    const blob = await downscale(file, opts.maxDim ?? 1280, opts.quality ?? 0.82);
    const id = uid('blob');
    const rec: StoredBlob = { blob, name, type: blob.type, createdAt: Date.now() };
    await db.put('blobs', id, rec);
    return id;
  },

  /** Resolve a blob id to an object URL (cached). Null if missing. */
  async url(id: string | undefined): Promise<string | null> {
    if (!id) return null;
    const cached = urlCache.get(id);
    if (cached) return cached;
    const rec = await db.get<StoredBlob>('blobs', id);
    if (!rec) return null;
    const url = URL.createObjectURL(rec.blob);
    urlCache.set(id, url);
    return url;
  },

  async get(id: string): Promise<StoredBlob | undefined> {
    return db.get<StoredBlob>('blobs', id);
  },

  async remove(id: string): Promise<void> {
    const u = urlCache.get(id);
    if (u) URL.revokeObjectURL(u);
    urlCache.delete(id);
    await db.delete('blobs', id);
  },

  /** Fill every <img data-blob="id"> under root with its stored image. */
  async hydrate(root: ParentNode): Promise<void> {
    const imgs = Array.from(root.querySelectorAll<HTMLImageElement>('img[data-blob]'));
    await Promise.all(
      imgs.map(async img => {
        const url = await media.url(img.dataset.blob);
        if (url) img.src = url;
        else img.alt = img.alt || 'Image unavailable';
      }),
    );
  },

  async toDataURL(id: string): Promise<string | null> {
    const rec = await db.get<StoredBlob>('blobs', id);
    if (!rec) return null;
    return new Promise(resolve => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => resolve(null);
      r.readAsDataURL(rec.blob);
    });
  },

  async fromDataURL(dataUrl: string, name = 'image'): Promise<string> {
    const blob = await (await fetch(dataUrl)).blob();
    return media.save(blob, name);
  },
};

/** `<img>` markup that media.hydrate() will fill in. Pass the result through innerHTML. */
export function blobImg(id: string | undefined, cls = '', alt = ''): string {
  if (!id) return '';
  return `<img data-blob="${id}" class="${cls}" alt="${alt.replace(/"/g, '&quot;')}" loading="lazy" />`;
}
