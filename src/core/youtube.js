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
