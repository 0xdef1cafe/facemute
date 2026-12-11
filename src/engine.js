import * as tf from '@tensorflow/tfjs';
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm';
import { TinyFaceDetectorOptions, detectAllFaces, nets } from '@vladmandic/face-api/dist/face-api.esm-nobundle.js';

const CACHE_LIMIT = 256;
const MAX_REMOTE_IMAGE_BYTES = 15_000_000;
const cache = new Map();
let model;
let queue = Promise.resolve();

function loadModel() {
  model ??= (async () => {
    tf.env().set('WASM_HAS_MULTITHREAD_SUPPORT', false);
    setWasmPaths(new URL('wasm/', window.location.href).href);
    if (!await tf.setBackend('wasm')) await tf.setBackend('cpu');
    await tf.ready();

    const directory = 'models';
    await Promise.all([
      nets.tinyFaceDetector.loadFromUri(directory),
      nets.faceLandmark68Net.loadFromUri(directory),
      nets.faceRecognitionNet.loadFromUri(directory),
    ]);
  })().catch(error => {
    model = undefined;
    throw error;
  });
  return model;
}

function facePreview(canvas, box) {
  const size = Math.min(canvas.width, canvas.height, Math.max(box.width, box.height) * 1.4);
  const startX = Math.max(0, Math.min(canvas.width - size, box.x + (box.width - size) / 2));
  const startY = Math.max(0, Math.min(canvas.height - size, box.y + (box.height - size) / 2));
  const thumbnail = document.createElement('canvas');
  thumbnail.width = thumbnail.height = 128;
  thumbnail.getContext('2d').drawImage(canvas, startX, startY, size, size, 0, 0, 128, 128);
  return thumbnail.toDataURL('image/jpeg', 0.82);
}

async function analyze(source, enrollment = false) {
  // Decode data URLs locally, without broadening the extension's network CSP.
  const blob = source.startsWith('data:')
    ? new Blob([Uint8Array.from(atob(source.split(',')[1]), byte => byte.charCodeAt(0))])
    : await download(source);
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    await loadModel();
    const faces = await detectAllFaces(canvas, new TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.45 }))
      .withFaceLandmarks()
      .withFaceDescriptors();
    if (enrollment) {
      if (faces.length !== 1) return { error: faces.length ? 'Use a photo with one face.' : 'No clear face found. Try a closer photo.' };
      const face = faces[0];
      return {
        reference: Array.from(face.descriptor, value => Number(value.toFixed(6))),
        preview: facePreview(canvas, face.detection.box),
      };
    }
    return faces.map(face => Array.from(face.descriptor));
  } finally {
    bitmap.close();
  }
}

async function download(url) {
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.ok || !mime?.startsWith('image/') || mime === 'image/svg+xml') {
    throw new Error('Image unavailable');
  }
  if (Number(response.headers.get('content-length')) > MAX_REMOTE_IMAGE_BYTES) throw new Error('Image too large');
  const photo = await response.blob();
  if (photo.size > MAX_REMOTE_IMAGE_BYTES) throw new Error('Image too large');
  return photo;
}

async function cachedDescriptors(url) {
  let faces = cache.get(url);
  if (faces) cache.delete(url);
  else faces = await analyze(url);
  cache.set(url, faces);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  return faces;
}

async function processImage(message) {
  if (message.type === 'enroll') return analyze(message.photo, true);
  if (message.type === 'frame') return { faces: await analyze(message.photo) };
  return { faces: await cachedDescriptors(message.url) };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.to !== 'engine' || sender.id !== chrome.runtime.id || sender.tab) return;
  const job = queue.then(() => processImage(message));
  queue = job.catch(() => {});
  job.then(reply, () => reply({
    error: message.type === 'enroll' && message.photo.startsWith('https:')
      ? 'Could not load this photo. Use a direct HTTPS image link.'
      : 'FaceMute could not scan this image.',
  }));
  return true;
});
