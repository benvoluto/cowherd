import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';
import { getImageDimensions, Image } from '@earendil-works/pi-tui';

export function previewLocalImage(marker: string) {
  const match = /^\[Image saved to (\/[^\r\n]+) \((image\/(?:png|jpeg|gif|webp))(?:, [^)]*)?\)\]$/.exec(marker);
  if (match === null) return undefined;
  const [, path, mimeType] = match;
  if (![tmpdir().replace(/\/$/, ''), '/tmp', '/private/tmp'].includes(dirname(path))) return undefined;
  if (!/\.(png|jpe?g|gif|webp)$/i.test(path)) return undefined;

  let descriptor: number | undefined;
  try {
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stats = fstatSync(descriptor);
    if (!stats.isFile() || stats.size < 1 || stats.size > 5 * 1024 * 1024) return undefined;
    const bytes = Buffer.alloc(stats.size);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(descriptor, bytes, offset, bytes.length - offset, null);
      if (count === 0) return undefined;
      offset += count;
    }
    const data = bytes.toString('base64');
    const dimensions = getImageDimensions(data, mimeType);
    if (dimensions === null || dimensions === undefined) return undefined;
    return new Image(data, mimeType, { fallbackColor: (text) => text }, { maxWidthCells: 60 }, dimensions);
  } catch {
    return undefined;
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}
