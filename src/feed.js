import { mediaUrl } from './media.js';
import { DISPLAY, resolveSettings, SETTINGS_KEY } from './settings.js';
import { COVERED, mediaCover } from './cover.js';
import { watchVideo } from './video.js';

const POST = 'article[data-testid="tweet"], main [role="article"][data-href], main [data-navigation-stop]:not([role="article"]) > article:not([role])';
const MEDIA = 'img, video[poster], [style*="pbs.twimg.com"]';
const PLAYER = '[data-testid="videoPlayer"], [role="group"][aria-label="Video"]';
const PENDING = 'data-facemute-pending';
const HIDDEN = 'data-facemute-hidden';
const SCAN_MARGIN = 850;
const POST_ATTRIBUTES = new Set(['data-testid', 'data-href', 'role']);
const states = new WeakMap();
const results = new Map();
let active = false;
let display = DISPLAY.hide;
let filterVideos = true;
let revision = 0;

function sources(post) {
  const media = new Map();
  for (const node of post.querySelectorAll(MEDIA)) {
    let url;
    if (node instanceof HTMLImageElement) {
      url = mediaUrl(node.src) || mediaUrl(node.currentSrc);
    } else if (node instanceof HTMLVideoElement) {
      url = mediaUrl(node.poster);
    } else {
      const source = node.style.backgroundImage.match(/url\(["']?(https:\/\/[^"'\s)]+)["']?\)/)?.[1];
      url = mediaUrl(source);
    }
    if (url) {
      if (!media.has(url)) media.set(url, []);
      media.get(url).push(node);
    }
  }
  return media;
}

function scanUrl(url) {
  if (results.has(url)) return results.get(url);
  const pending = chrome.runtime.sendMessage({ to: 'worker', type: 'scan', url })
    .then(response => response?.match ?? null, () => null);
  results.set(url, pending);
  pending.then(match => {
    if (match === null && results.get(url) === pending) results.delete(url);
  });
  if (results.size > 384) results.delete(results.keys().next().value);
  return pending;
}

function sameMedia(previous, next) {
  if (previous?.size !== next.size) return false;
  for (const [url, elements] of next) {
    const old = previous.get(url);
    if (old?.length !== elements.length || !elements.every((element, index) => element === old[index])) return false;
  }
  return true;
}

function videoKey(video) {
  return mediaUrl(video.poster) || video.currentSrc;
}

function playerOf(post, video) {
  const player = video.closest(PLAYER);
  return player && post.contains(player) ? player : video;
}

function showMatch(post, state, key, nodes, videos) {
  if (state.shown.has(key)) return;
  if (display === DISPLAY.hide) {
    for (const watcher of state.videos.values()) watcher.block();
    post.setAttribute(HIDDEN, '');
    state.reveal?.();
    return;
  }

  const targets = new Set(nodes);
  for (const [video, watcher] of videos) {
    watcher.block();
    targets.add(playerOf(post, video));
  }
  state.cover ??= mediaCover(post);
  state.cover.add(key, [...targets], () => {
    state.shown.add(key);
    for (const [video, watcher] of videos) {
      state.shown.add(videoKey(video));
      watcher.allow();
    }
  });
}

function syncVideos(post, state) {
  const videos = new Set(post.querySelectorAll('video'));
  let changed = false;
  for (const [video, watcher] of state.videos) {
    if (videos.has(video)) continue;
    watcher.stop();
    state.videos.delete(video);
    changed = true;
  }
  for (const video of videos) {
    if (state.videos.has(video)) continue;
    changed = true;
    state.videos.set(video, watchVideo(video, {
      enabled: () => filterVideos && !state.shown.has(videoKey(video)) && !post.hasAttribute(HIDDEN),
      onMatch: watcher => showMatch(post, state, videoKey(video), [], [[video, watcher]]),
      onSourceChange: () => {
        if (state.cover || post.hasAttribute(HIDDEN)) {
          state.media = undefined;
          track(post);
        }
      },
    }));
  }
  return changed;
}

function releaseVideos(state) {
  for (const watcher of state.videos.values()) watcher.stop();
  state.videos.clear();
}

function scan(post, state) {
  const generation = revision;
  const media = sources(post);
  const postLink = post.getAttribute('data-href') ?? post.querySelector('a[href*="/status/"] time')?.closest('a')?.getAttribute('href');
  const moved = postLink !== state.postLink;
  if (moved) {
    state.shown.clear();
    releaseVideos(state);
  }
  const videoChanged = syncVideos(post, state);
  if (!moved && !videoChanged && sameMedia(state.media, media)) {
    state.cover?.layout();
    return;
  }

  const job = Symbol();
  state.job = job;
  state.media = media;
  state.postLink = postLink;
  state.failed = false;
  state.reveal?.();
  state.cover?.clear();
  state.cover = undefined;
  post.removeAttribute(HIDDEN);
  for (const [video, watcher] of state.videos) {
    watcher.allow();
    if (watcher.matches()) showMatch(post, state, videoKey(video), [], [[video, watcher]]);
  }
  if (!media.size) return;

  for (const nodes of media.values()) {
    // X can recycle media nodes and carry over attributes from their prior post.
    nodes.forEach(node => node.removeAttribute(COVERED));
  }
  const pending = new Set([...media].filter(([url]) => !state.shown.has(url)).flatMap(([, nodes]) => nodes));
  pending.forEach(node => node.setAttribute(PENDING, ''));
  const timer = setTimeout(reveal, 2500);
  state.reveal = reveal;

  function reveal() {
    clearTimeout(timer);
    pending.forEach(node => node.removeAttribute(PENDING));
    pending.clear();
    state.reveal = undefined;
  }

  let failed = false;
  const jobs = [...media].map(async ([url, nodes]) => {
    if (state.shown.has(url)) return;
    const match = await scanUrl(url);
    if (generation !== revision || state.job !== job || states.get(post) !== state || !post.isConnected) return;
    if (match === true) {
      const videos = [...state.videos].filter(([video]) => videoKey(video) === url ||
        nodes.some(node => playerOf(post, video).contains(node)));
      showMatch(post, state, url, nodes, videos);
    }
    for (const node of nodes) {
      node.removeAttribute(PENDING);
      pending.delete(node);
    }
    if (match === null) failed = true;
  });
  Promise.all(jobs).then(() => {
    if (generation !== revision || state.job !== job || states.get(post) !== state) return;
    state.reveal?.();
    state.failed = failed;
  });
}

const nearby = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    const state = states.get(target);
    if (!active || !state) continue;
    state.near = isIntersecting;
    if (isIntersecting) {
      if (state.failed && !target.hasAttribute(HIDDEN)) state.media = undefined;
      scan(target, state);
    }
  }
}, { rootMargin: `${SCAN_MARGIN}px 0px` });

function track(post) {
  if (!active || !post?.isConnected || post.parentElement?.closest(POST)) return;
  let state = states.get(post);
  if (!state) {
    // Start the first check in this DOM update, before IntersectionObserver's first delivery.
    const { top, bottom } = post.getBoundingClientRect();
    state = { near: bottom > -SCAN_MARGIN && top < window.innerHeight + SCAN_MARGIN, shown: new Set(), videos: new Map() };
    states.set(post, state);
    nearby.observe(post);
  }
  if (state.near || state.cover || post.hasAttribute(HIDDEN)) scan(post, state);
}

function outerPost(node) {
  let post = node.closest(POST);
  while (post?.parentElement?.closest(POST)) post = post.parentElement.closest(POST);
  return post;
}

const changes = new MutationObserver(mutations => {
  if (!active) return;
  const posts = new Set();
  for (const { type, target, attributeName, addedNodes, removedNodes } of mutations) {
    if (type === 'attributes') {
      if (!POST_ATTRIBUTES.has(attributeName) && !target.matches(`${MEDIA}, video`)) continue;
      if (states.has(target) && !target.matches(POST)) release(target);
    }
    if (target instanceof Element) posts.add(outerPost(target));
    for (const node of addedNodes) {
      if (!(node instanceof Element)) continue;
      if (node.matches(POST)) posts.add(outerPost(node));
      for (const post of node.querySelectorAll(POST)) posts.add(outerPost(post));
    }
    for (const node of removedNodes) {
      if (node instanceof Element && !node.isConnected) {
        if (node.matches(POST)) release(node);
        for (const post of node.querySelectorAll(POST)) release(post);
      }
    }
  }
  posts.forEach(track);
});

function release(post) {
  const state = states.get(post);
  if (!state) return;
  nearby.unobserve(post);
  state.reveal?.();
  state.cover?.clear();
  releaseVideos(state);
  states.delete(post);
  post.removeAttribute(HIDDEN);
}

function onLoad(event) {
  if (event.target instanceof HTMLImageElement) track(outerPost(event.target));
}

function configure(savedSettings) {
  const settings = resolveSettings(savedSettings);
  revision++;
  display = settings.display;
  filterVideos = settings.filterVideos;
  active = settings.enabled && settings.people.some(person => person.references.length);
  results.clear();
  nearby.disconnect();
  changes.disconnect();
  document.removeEventListener('load', onLoad, true);
  for (const post of document.querySelectorAll(POST)) {
    release(post);
  }
  if (!active) return;

  changes.observe(document, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ['src', 'srcset', 'poster', 'style', ...POST_ATTRIBUTES],
  });
  document.addEventListener('load', onLoad, true);
  document.querySelectorAll(POST).forEach(track);
}

chrome.storage.onChanged.addListener((updates, area) => {
  if (area === 'local' && updates[SETTINGS_KEY]) configure(updates[SETTINGS_KEY].newValue);
});
chrome.storage.local.get(SETTINGS_KEY).then(settings => {
  if (revision === 0) configure(settings[SETTINGS_KEY]);
});
