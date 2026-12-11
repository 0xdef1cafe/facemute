export function directPhotoUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

export function imageOrigin(url) {
  return `https://${url.hostname}/*`;
}
