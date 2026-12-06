import { createWorker } from 'tesseract.js';

export async function readPackage(image, onProgress) {
  let worker;
  try {
    worker = await createWorker(['chi_sim', 'eng'], 1, {
      workerPath: '/ocr/worker.min.js',
      corePath: '/ocr/tesseract-core-lstm.wasm.js',
      langPath: '/ocr',
      workerBlobURL: false,
      logger: info => {
        if (info.status === 'recognizing text') onProgress(Math.round(info.progress * 100));
      },
    });
    return (await worker.recognize(image)).data.text.trim();
  } finally {
    await worker?.terminate();
  }
}
