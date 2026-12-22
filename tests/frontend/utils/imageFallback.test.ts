import {
  fallbackImageUrl,
  installImageFallback,
} from '../../../src/renderer/utils/imageFallback';

const OLD = 'https://lastfm-img.freetls.fastly.net/i/u/300x300/abc.jpg';
const NEW = 'https://lastfm.freetls.fastly.net/i/u/300x300/abc.jpg';

describe('fallbackImageUrl', () => {
  it('moves a Last.fm cover from the old image host to the current one', () => {
    expect(fallbackImageUrl(OLD)).toBe(NEW);
  });

  it('has nothing to try for other images', () => {
    expect(fallbackImageUrl(NEW)).toBeNull();
    expect(fallbackImageUrl('https://i.discogs.com/x.jpg')).toBeNull();
    expect(fallbackImageUrl('not a url')).toBeNull();
    expect(fallbackImageUrl('')).toBeNull();
  });
});

describe('installImageFallback', () => {
  let uninstall: () => void;
  beforeEach(() => {
    uninstall = installImageFallback(document);
  });
  afterEach(() => {
    uninstall();
    document.body.innerHTML = '';
  });

  const brokenImage = (src: string, attrs: Record<string, string> = {}) => {
    const img = document.createElement('img');
    img.src = src;
    for (const [k, v] of Object.entries(attrs)) img.setAttribute(k, v);
    document.body.appendChild(img);
    img.dispatchEvent(new Event('error'));
    return img;
  };

  it('retries a broken Last.fm cover on the current host', () => {
    expect(brokenImage(OLD).src).toBe(NEW);
  });

  it('tries once: a broken image on the current host is left alone', () => {
    const img = brokenImage(OLD);
    img.dispatchEvent(new Event('error'));
    expect(img.src).toBe(NEW);
  });

  it('leaves other broken images alone', () => {
    expect(brokenImage('https://i.discogs.com/x.jpg').src).toBe(
      'https://i.discogs.com/x.jpg'
    );
  });

  it('leaves images that handle their own fallback alone', () => {
    expect(brokenImage(OLD, { 'data-own-fallback': '' }).src).toBe(OLD);
  });

  it('stops when uninstalled', () => {
    uninstall();
    expect(brokenImage(OLD).src).toBe(OLD);
  });
});
