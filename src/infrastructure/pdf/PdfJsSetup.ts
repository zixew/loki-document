import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let isConfigured = false;

export function ensurePdfJsWorker(): typeof pdfjsLib {
  if (!isConfigured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    isConfigured = true;
  }
  return pdfjsLib;
}
