import { mediaUrl } from './media.js';
import { directPhotoUrl, imageOrigin } from './photo-url.js';
import { DISPLAY, readSettings, SETTINGS_KEY } from './settings.js';

const ENGINE_PAGE = new URL('engine.html', self.location.href);
const SETTINGS_PAGES = new Set(['popup.html', 'options.html'].map(path => new URL(path, self.location.href).href));
const SITE_ORIGINS = new Set(['https://x.com', 'https://twitter.com', 'https://www.twitter.com']);
const MATCH_DISTANCE = 0.48;
let openingEngine;
let settingsQueue = Promise.resolve();

async function ensureEngine() {
  if (!openingEngine) {
    openingEngine = (async () => {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [ENGINE_PAGE.href],
      });
      if (!contexts.length) {
        await chrome.offscreen.createDocument({
          url: ENGINE_PAGE.pathname.slice(1),
          reasons: ['BLOBS'],
          justification: 'Decode X photos and compare faces with locally saved references.',
        });
      }
    })().finally(() => { openingEngine = undefined; });
  }
  await openingEngine;
}

function matches(face, reference) {
  if (face.length !== reference.length) return false;
  let distanceSquared = 0;
  for (let index = 0; index < face.length; index++) {
    distanceSquared += (face[index] - reference[index]) ** 2;
    if (distanceSquared >= MATCH_DISTANCE ** 2) return false;
  }
  return true;
}

async function sendToEngine(request) {
  await ensureEngine();
  return chrome.runtime.sendMessage({ to: 'engine', ...request });
}

async function scan(request) {
  const { enabled, people, filterVideos } = await readSettings();
  if (request.type === 'frame' && !filterVideos) return { match: false };
  const references = enabled ? people.flatMap(person => person.references) : [];
  if (!references.length) return { match: false };

  const response = await sendToEngine(request);
  if (!response?.faces) return response;
  return { match: response.faces.some(face => references.some(reference => matches(face, reference))) };
}

function changeSettings(mutate) {
  const job = settingsQueue.then(async () => {
    const settings = await readSettings();
    const details = mutate(settings);
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
    return { ok: true, ...details };
  });
  settingsQueue = job.catch(() => {});
  return job;
}

async function enroll(photo, name) {
  const response = await sendToEngine({ type: 'enroll', photo });
  if (!response?.reference) return response;
  return changeSettings(settings => {
    const current = settings.people.find(person => person.name.toLowerCase() === name.toLowerCase());
    if (current) {
      current.references.push(response.reference);
      current.preview = response.preview;
    } else {
      settings.people.push({ id: crypto.randomUUID(), name, references: [response.reference], preview: response.preview });
    }
    return { name: current?.name ?? name };
  });
}

async function enrollFromUrl(link, name) {
  if (!await chrome.permissions.contains({ origins: [imageOrigin(link)] })) {
    return { error: 'Allow access to the image site before saving.' };
  }
  return enroll(link.href, name);
}

function fromSettingsPage(message) {
  const { type, id, enabled, display, photo } = message;
  if (type === 'toggle' && typeof enabled === 'boolean') {
    return changeSettings(settings => { settings.enabled = enabled; });
  }
  if (type === 'display' && (display === DISPLAY.cover || display === DISPLAY.hide)) {
    return changeSettings(settings => { settings.display = display; });
  }
  if (type === 'filter-videos' && typeof enabled === 'boolean') {
    return changeSettings(settings => { settings.filterVideos = enabled; });
  }
  if (type === 'unmute' && typeof id === 'string') {
    return changeSettings(settings => { settings.people = settings.people.filter(person => person.id !== id); });
  }
  const name = typeof message.name === 'string' ? message.name.trim() : '';
  if (type !== 'enroll' || !name || name.length > 50 || typeof photo !== 'string' || photo.length > 4_000_000) return;
  if (/^data:image\/jpeg;base64,/.test(photo)) return enroll(photo, name);
  const link = directPhotoUrl(photo);
  if (link) return enrollFromUrl(link, name);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.to !== 'worker' || sender.id !== chrome.runtime.id) return;
  let result;
  if (sender.frameId === 0 && SITE_ORIGINS.has(sender.origin)) {
    if (message.type === 'scan') {
      const url = mediaUrl(message.url);
      if (url) result = scan({ type: 'scan', url });
    } else if (message.type === 'frame' && typeof message.photo === 'string' &&
               message.photo.length <= 450_000 && /^data:image\/jpeg;base64,/.test(message.photo)) {
      result = scan({ type: 'frame', photo: message.photo });
    }
  } else if (SETTINGS_PAGES.has(sender.url)) {
    result = fromSettingsPage(message);
  }
  if (!result) {
    reply({ error: 'FaceMute could not process this request.' });
    return;
  }
  result.then(reply, () => reply({ error: message.type === 'enroll' && directPhotoUrl(message.photo)
    ? 'Could not load this photo. Use a direct HTTPS image link.'
    : message.type === 'scan' || message.type === 'enroll' ? 'FaceMute could not scan this image.' : 'Could not save changes.' }));
  return true;
});
