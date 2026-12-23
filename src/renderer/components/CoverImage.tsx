import React, { useState } from 'react';

import { fallbackImageUrl } from '../utils/imageFallback';

interface CoverImageProps
  extends Omit<React.ComponentPropsWithoutRef<'img'>, 'src' | 'onError'> {
  src: string | null | undefined;
  /** Shown when there is no image, or the image doesn't load */
  fallback: React.ReactNode;
}

/**
 * A cover image that falls back to a placeholder instead of the browser's
 * broken-image icon when the URL is missing or fails to load. A Last.fm
 * cover on its old image host is tried on the current host first.
 */
const CoverImage: React.FC<CoverImageProps> = ({
  src,
  fallback,
  alt = '',
  ...imgProps
}) => {
  // What failed, for this src: the src itself, then its retry
  const [failed, setFailed] = useState<{ src: string; urls: string[] }>({
    src: '',
    urls: [],
  });
  if (!src) return <>{fallback}</>;
  const tried = failed.src === src ? failed.urls : [];
  const candidates = [src, fallbackImageUrl(src)].filter((url): url is string =>
    Boolean(url)
  );
  const current = candidates.find(url => !tried.includes(url));
  if (!current) return <>{fallback}</>;
  return (
    <img
      {...imgProps}
      src={current}
      alt={alt}
      data-own-fallback=''
      onError={() => setFailed({ src, urls: [...tried, current] })}
    />
  );
};

export default CoverImage;
