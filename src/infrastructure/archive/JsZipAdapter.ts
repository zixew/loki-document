import JSZip from 'jszip';
import type { ArchiveEntry } from '@/domain/entities/Document';
import type { IArchiveEngine } from '@/domain/ports/Engines';

export class JsZipAdapter implements IArchiveEngine {
  public async createZip(entries: ArchiveEntry[]): Promise<Uint8Array> {
    const zip = new JSZip();
    for (const entry of entries) {
      zip.file(entry.fileName, entry.bytes);
    }
    return zip.generateAsync({ type: 'uint8array' });
  }
}
