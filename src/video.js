export const VIDEO_CHECKING = 'data-facemute-video-checking';
const FRAME_SPACING = 0.7;
const TAB_INTERVAL = 550;
const CHECK_TIMEOUT = 1600;
const watchers = new WeakMap();
let nextFrame = 0;
let busy = false;

const visibleVideos = new IntersectionObserver(entries => {
  for (const entry of entries) watchers.get(entry.target)?.setVisible(entry.isIntersecting);
});

function jpegFrame(video) {
  const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.78);
}

function directXVideo(source) {
  try {
    const url = new URL(source);
    return url.origin === 'https://video.twimg.com' && url.pathname.endsWith('.mp4');
  } catch {
    return false;
  }
}

function waitForVideo(video, name, signal, start) {
  return new Promise((resolve, reject) => {
    const events = new AbortController();
    function finish(callback, value) {
      events.abort();
      signal.removeEventListener('abort', abort);
      callback(value);
    }
    function abort() { finish(reject, signal.reason); }
    if (signal.aborted) {
      abort();
      return;
    }
    video.addEventListener(name, () => finish(resolve), { once: true, signal: events.signal });
    video.addEventListener('error', () => finish(reject, video.error), { once: true, signal: events.signal });
    signal.addEventListener('abort', abort, { once: true });
    start();
  });
}

export function watchVideo(video, { enabled, onMatch, onSourceChange }) {
  const events = new AbortController();
  let visible = false;
  let source = video.currentSrc;
  let lastSample = null;
  let unsupported = false;
  let blocked = false;
  let matched = false;
  let retry;
  let curtain;
  let mirror;

  function uncoverFirstFrame() {
    clearTimeout(curtain);
    video.removeAttribute(VIDEO_CHECKING);
  }

  function resetSource() {
    if (source === video.currentSrc) return;
    source = video.currentSrc;
    lastSample = null;
    unsupported = false;
    matched = false;
    blocked = false;
    if (mirror) {
      mirror.removeAttribute('src');
      mirror.load();
      mirror = undefined;
    }
    uncoverFirstFrame();
    onSourceChange();
  }

  function shouldSample() {
    return visible && document.visibilityState === 'visible' && video.isConnected &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0 &&
      !video.seeking && !unsupported && !blocked && !events.signal.aborted && enabled();
  }

  async function frame(position, currentSource) {
    if (!mirror) {
      try {
        return jpegFrame(video);
      } catch (error) {
        if (error.name !== 'SecurityError' || !directXVideo(currentSource)) throw error;
      }
      // Keep the X player untouched. Its CDN also serves an anonymous CORS rendition.
      mirror = document.createElement('video');
      mirror.crossOrigin = 'anonymous';
      mirror.muted = true;
      mirror.preload = 'auto';
    }
    const copy = mirror;
    const signal = AbortSignal.any([events.signal, AbortSignal.timeout(3500)]);
    if (!copy.src) await waitForVideo(copy, 'loadeddata', signal, () => { copy.src = currentSource; });
    const time = Math.min(position, Math.max(0, copy.duration - 0.06));
    if (Math.abs(copy.currentTime - time) > 0.04) {
      await waitForVideo(copy, 'seeked', signal, () => { copy.currentTime = time; });
    }
    return jpegFrame(copy);
  }

  async function sample() {
    clearTimeout(retry);
    resetSource();
    if (!shouldSample()) return;
    const position = video.currentTime;
    if (lastSample !== null && Math.abs(position - lastSample) < FRAME_SPACING) return;
    const delay = Math.max(0, nextFrame - performance.now());
    if (busy || delay > 0) {
      retry = setTimeout(sample, Math.max(120, delay));
      return;
    }

    busy = true;
    nextFrame = performance.now() + TAB_INTERVAL;
    if (lastSample === null) {
      video.setAttribute(VIDEO_CHECKING, '');
      curtain = setTimeout(uncoverFirstFrame, CHECK_TIMEOUT);
    }
    lastSample = position;
    const currentSource = source;
    try {
      const photo = await frame(position, currentSource);
      if (events.signal.aborted || currentSource !== video.currentSrc) return;
      const result = await chrome.runtime.sendMessage({ to: 'worker', type: 'frame', photo });
      if (result?.match && !events.signal.aborted && currentSource === video.currentSrc && enabled()) {
        matched = true;
        api.block();
        onMatch(api);
      }
    } catch {
      if (currentSource === video.currentSrc) unsupported = true;
    } finally {
      busy = false;
      uncoverFirstFrame();
    }
  }

  const api = {
    setVisible(value) {
      visible = value;
      if (value) sample();
    },
    block() {
      blocked = true;
      video.pause();
    },
    allow() { blocked = false; },
    matches() { return matched && source === video.currentSrc; },
    stop() {
      events.abort();
      clearTimeout(retry);
      uncoverFirstFrame();
      visibleVideos.unobserve(video);
      watchers.delete(video);
      if (mirror) {
        mirror.removeAttribute('src');
        mirror.load();
      }
    },
  };

  const options = { signal: events.signal };
  for (const event of ['loadeddata', 'timeupdate', 'emptied']) {
    video.addEventListener(event, sample, options);
  }
  video.addEventListener('play', () => {
    resetSource();
    if (blocked) video.pause();
    else sample();
  }, options);
  video.addEventListener('seeked', () => {
    if (!blocked) {
      lastSample = null;
      sample();
    }
  }, options);
  document.addEventListener('visibilitychange', sample, options);
  watchers.set(video, api);
  visibleVideos.observe(video);
  return api;
}
