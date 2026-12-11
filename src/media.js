const POST_MEDIA = /^\/(media|amplify_video_thumb|ext_tw_video_thumb|tweet_video_thumb|card_img)\//;

export function mediaUrl(source) {
  try {
    const url = new URL(source);
    if (url.origin !== 'https://pbs.twimg.com' || !POST_MEDIA.test(url.pathname)) return null;
    if (url.username || url.password) return null;
    url.hash = '';
    if (url.pathname.startsWith('/media/')) {
      // Old Twitter URLs use a filename suffix while X uses a query parameter.
      url.pathname = url.pathname.replace(/:(?:thumb|small|medium|large|orig)$/, '');
      url.searchParams.set('name', 'small');
    }
    return url.href;
  } catch {
    return null;
  }
}
