// YouTube links are pasted by hand, so accept anything a person would paste:
// a full watch link, a share link, a shorts link, an embed link, or a bare id.
export function parseYouTubeId(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return '';
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;

  const patterns = [
    /youtube\.com\/watch\?[^#]*\bv=([A-Za-z0-9_-]{11})/,
    /youtu\.be\/([A-Za-z0-9_-]{11})/,
    /youtube\.com\/embed\/([A-Za-z0-9_-]{11})/,
    /youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/,
    /youtube\.com\/live\/([A-Za-z0-9_-]{11})/,
  ];

  for (const pattern of patterns) {
    const match = raw.match(pattern);
    if (match) return match[1];
  }
  return '';
}

export function youtubeEmbedUrl(id) {
  return `https://www.youtube.com/embed/${id}?rel=0&playsinline=1`;
}

// The thumbnail needs no key and no API: this URL is stable for any video that
// can be embedded. Private videos return a placeholder image.
export function youtubeThumbnailUrl(id) {
  return `https://img.youtube.com/vi/${id}/hqdefault.jpg`;
}

// Title and thumbnail come from YouTube's public oEmbed endpoint, which needs no
// API key and allows browser requests from this origin. A private or deleted
// video answers with an error, and the caller keeps whatever it had.
export async function fetchYouTubeMeta(id) {
  const videoId = parseYouTubeId(id);
  if (!videoId) return null;

  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${videoId}`,
  )}&format=json`;

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 6000) : null;

  try {
    const response = await fetch(endpoint, { signal: controller?.signal });
    if (!response.ok) return null;
    const data = await response.json();
    return {
      id: videoId,
      title: String(data.title || '').trim(),
      author: String(data.author_name || '').trim(),
      thumbnail: String(data.thumbnail_url || '').trim() || youtubeThumbnailUrl(videoId),
    };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
