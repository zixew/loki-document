import type { DocumentInput, OutputArtifact } from '@/domain/entities/Document';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(2)} MB`;
}

export async function readFileToDocumentInput(file: File): Promise<DocumentInput> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  return {
    id: `doc-${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    mimeType: file.type || inferMimeFromName(file.name),
    bytes,
    sizeBytes: bytes.byteLength,
  };
}

export function getFileExtension(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  return dotIdx > 0 ? fileName.slice(dotIdx + 1).toLowerCase() : '';
}

function inferMimeFromName(fileName: string): string {
  const ext = getFileExtension(fileName);
  switch (ext) {
    case 'pdf':
      return 'application/pdf';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'csv':
      return 'text/csv';
    case 'json':
      return 'application/json';
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'md':
      return 'text/markdown';
    case 'rtf':
      return 'application/rtf';
    default:
      return 'text/plain';
  }
}

export function createArtifactObjectUrl(artifact: OutputArtifact): string {
  const copy = new Uint8Array(artifact.bytes);
  const blob = new Blob([copy], { type: artifact.mimeType });
  return URL.createObjectURL(blob);
}
