/**
 * Broken images: one more try somewhere that should work. Saved Last.fm
 * covers point at Last.fm's old image host, which now and then fails for
 * an image its current host serves fine; the saved links stay as they are.
 */

const OLD_LASTFM_HOST = 'lastfm-img.freetls.fastly.net';
const LASTFM_HOST = 'lastfm.freetls.fastly.net';

/** Where to try a broken image next, or null when there's nowhere */
export function fallbackImageUrl(src: string): string | null {
  try {
    const url = new URL(src);
    if (url.hostname !== OLD_LASTFM_HOST) return null;
    url.hostname = LASTFM_HOST;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Retries every broken image on the page once (the retry's host is never
 * retried again). Images with a data-own-fallback attribute, such as
 * CoverImage, are left to handle it themselves. Returns the uninstaller.
 */
export function installImageFallback(doc: typeof document): () => void {
  const onError = (event: Event) => {
    const img = event.target as HTMLElement | null;
    if (img?.tagName !== 'IMG' || img.hasAttribute('data-own-fallback')) {
      return;
    }
    const image = img as HTMLElement & { src: string; currentSrc: string };
    const next = fallbackImageUrl(image.currentSrc || image.src);
    if (next) image.src = next;
  };
  // Error events don't bubble, so listen on the way down
  doc.addEventListener('error', onError, true);
  return () => doc.removeEventListener('error', onError, true);
}
