export const COVERED = 'data-facemute-covered';
const ANCHOR = 'data-facemute-cover-anchor';

export function mediaCover(post) {
  const layer = document.createElement('div');
  layer.className = 'facemute-layer';
  const entries = new Map();
  const observer = new ResizeObserver(layout);
  if (getComputedStyle(post).position === 'static') post.setAttribute(ANCHOR, '');
  post.append(layer);
  observer.observe(post);

  function layout() {
    const origin = layer.getBoundingClientRect();
    const scaleX = origin.width / layer.offsetWidth || 1;
    const scaleY = origin.height / layer.offsetHeight || 1;
    for (const [media, { notice }] of entries) {
      const rect = media.getBoundingClientRect();
      notice.hidden = !rect.width || !rect.height;
      if (notice.hidden) continue;
      const width = rect.width / scaleX;
      const height = rect.height / scaleY;
      notice.style.left = `${(rect.left - origin.left) / scaleX}px`;
      notice.style.top = `${(rect.top - origin.top) / scaleY}px`;
      notice.style.width = `${width}px`;
      notice.style.height = `${height}px`;
      notice.classList.toggle('facemute-notice-compact', width < 230 || height < 110);
    }
  }

  function remove(media) {
    entries.get(media)?.notice.remove();
    entries.delete(media);
    observer.unobserve(media);
    media.removeAttribute(COVERED);
  }

  function reveal(url) {
    for (const [media, entry] of entries) {
      if (entry.url === url) remove(media);
    }
  }

  function add(url, candidates, show) {
    const insidePost = candidates.filter(node => post.contains(node));
    for (const media of insidePost) {
      if (entries.has(media) || insidePost.some(node => node !== media && node.contains(media))) continue;

      const notice = document.createElement('div');
      notice.className = 'facemute-notice';
      const mark = document.createElement('span');
      mark.className = 'facemute-notice-mark';
      mark.setAttribute('aria-hidden', 'true');
      const text = document.createElement('strong');
      text.textContent = 'This contains a muted face.';
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Show media';
      button.addEventListener('click', event => {
        event.stopPropagation();
        reveal(url);
        show();
      });
      notice.addEventListener('click', event => event.stopPropagation());
      notice.append(mark, text, button);
      entries.set(media, { notice, url });
      media.setAttribute(COVERED, '');
      layer.append(notice);
      observer.observe(media);
    }
    layout();
  }

  function clear() {
    observer.disconnect();
    for (const media of entries.keys()) media.removeAttribute(COVERED);
    entries.clear();
    layer.remove();
    post.removeAttribute(ANCHOR);
  }

  return { add, clear, layout };
}
