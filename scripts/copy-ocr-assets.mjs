import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'ocr');
const coreDir = path.join(root, 'node_modules', 'tesseract.js-core');
const workerFile = path.join(root, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js');

// Tesseract picks one of these LSTM builds at runtime from CPU feature detection.
const CORE_FILES = [
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.wasm.js',
];
const LANGS = ['eng', 'ind'];

rmSync(outDir, { recursive: true, force: true });
mkdirSync(path.join(outDir, 'core'), { recursive: true });
mkdirSync(path.join(outDir, 'lang'), { recursive: true });

if (!existsSync(workerFile)) {
  throw new Error(`Missing ${workerFile}. Run npm install first.`);
}
cpSync(workerFile, path.join(outDir, 'worker.min.js'));

for (const file of CORE_FILES) {
  cpSync(path.join(coreDir, file), path.join(outDir, 'core', file));
}

for (const lang of LANGS) {
  const file = `${lang}.traineddata.gz`;
  cpSync(
    path.join(root, 'node_modules', '@tesseract.js-data', lang, '4.0.0_best_int', file),
    path.join(outDir, 'lang', file)
  );
}

console.log(`OCR assets copied to ${path.relative(root, outDir)}`);
