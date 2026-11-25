import {
  albumHref,
  albumPage,
  backLink,
  currentPage,
  openAlbum,
  openRecord,
  readAlbumFromUrl,
  recordHref,
  recordPage,
} from '../../../src/renderer/utils/detailLinks';

const query = (hash: string) =>
  Object.fromEntries(new URLSearchParams(hash.split('?')[1] ?? ''));

describe('detailLinks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.location.hash = '';
  });

  describe('currentPage (the page being left)', () => {
    it('is the route alone when the page has no address of its own', () => {
      window.location.hash = '#stats';
      expect(currentPage()).toEqual({ from: 'stats' });
    });

    it("keeps the page's own address, without its back links", () => {
      window.location.hash =
        '#history?view=tracks&from=stats&returnTo=stats%3Ftab%3Dx';
      expect(currentPage()).toEqual({
        from: 'history',
        returnTo: 'history?view=tracks',
      });
    });
  });

  describe('albumHref and recordHref', () => {
    it('put the album in the URL, with the way back', () => {
      window.location.hash = '#release-details?id=42&from=collection';

      const href = albumHref('Sigur Rós', 'Ágætis byrjun & more');

      expect(href.startsWith('#album?')).toBe(true);
      expect(query(href)).toEqual({
        artist: 'Sigur Rós',
        album: 'Ágætis byrjun & more',
        from: 'release-details',
        returnTo: 'release-details?id=42',
      });
    });

    it('put the record id in the URL', () => {
      window.location.hash = '#album?artist=Weezer&album=Pinkerton';

      const href = recordHref(4702208);

      expect(href.startsWith('#release-details?')).toBe(true);
      expect(query(href)).toEqual({
        id: '4702208',
        from: 'album',
        returnTo: 'album?artist=Weezer&album=Pinkerton',
      });
    });
  });

  describe('albumPage', () => {
    it('is an album overview to come back to, by name', () => {
      expect(albumPage('Weezer', 'Pinkerton')).toEqual({
        from: 'album',
        returnTo: 'album?artist=Weezer&album=Pinkerton',
      });
    });
  });

  describe('recordPage', () => {
    it('is a record to come back to, by id', () => {
      expect(recordPage(42)).toEqual({
        from: 'release-details',
        returnTo: 'release-details?id=42',
      });
    });
  });

  describe('openAlbum', () => {
    it('navigates by URL and still stores the album as a fallback', () => {
      window.location.hash = '#stats';

      openAlbum('Weezer', 'Pinkerton');

      expect(query(window.location.hash)).toEqual({
        artist: 'Weezer',
        album: 'Pinkerton',
        from: 'stats',
      });
      expect(localStorage.setItem).toHaveBeenCalledWith(
        'selectedAlbum',
        JSON.stringify({ artist: 'Weezer', album: 'Pinkerton' })
      );
    });
  });

  describe('openRecord', () => {
    it('navigates by id and stores the record, and ownership when known', () => {
      window.location.hash = '#history';

      openRecord({ id: 7, artist: 'Luna', title: 'Penthouse', owned: true });

      expect(query(window.location.hash)).toEqual({ id: '7', from: 'history' });
      expect(localStorage.setItem).toHaveBeenCalledWith(
        'selectedRelease',
        JSON.stringify({ id: 7, artist: 'Luna', title: 'Penthouse' })
      );
      expect(localStorage.setItem).toHaveBeenCalledWith(
        'selectedCollectionItemId',
        '7'
      );
    });

    it("doesn't claim ownership it wasn't told about", () => {
      openRecord({ id: 7 });

      expect(localStorage.setItem).not.toHaveBeenCalledWith(
        'selectedCollectionItemId',
        expect.anything()
      );
    });

    it('can keep the page from scrolling (pushState, one hashchange)', () => {
      window.location.hash = '#collection';
      const pushState = jest.spyOn(window.history, 'pushState');
      const changes = jest.fn();
      window.addEventListener('hashchange', changes);

      openRecord({ id: 7, owned: true }, { keepScroll: true });

      expect(pushState).toHaveBeenCalledWith(
        null,
        '',
        '#release-details?id=7&from=collection'
      );
      expect(changes).toHaveBeenCalledTimes(1);
      window.removeEventListener('hashchange', changes);
      pushState.mockRestore();
    });
  });

  describe('backLink', () => {
    it('returns to the exact page left, named by its route', () => {
      window.location.hash =
        '#release-details?id=1&from=album&returnTo=album%3Fartist%3DWeezer%26album%3DPinkerton';

      expect(backLink('collection')).toEqual({
        target: 'album?artist=Weezer&album=Pinkerton',
        label: 'Back to Album',
      });
    });

    it('falls back to the route alone (older links)', () => {
      window.location.hash = '#release-details?id=1&from=album';

      expect(backLink('collection')).toEqual({
        target: 'album',
        label: 'Back to Album',
      });
    });

    it('ignores a return address outside the app or for another page', () => {
      window.location.hash =
        '#album?artist=a&album=b&from=history&returnTo=https%3A%2F%2Fevil.example';
      expect(backLink('stats').target).toBe('history');

      window.location.hash =
        '#album?artist=a&album=b&from=history&returnTo=stats%3Ftab%3D1';
      expect(backLink('stats').target).toBe('history');
    });

    it('uses the fallback with no way back given, or an unknown one', () => {
      window.location.hash = '#album?artist=a&album=b';
      expect(backLink('stats')).toEqual({
        target: 'stats',
        label: 'Back to Stats',
      });

      window.location.hash = '#album?artist=a&album=b&from=nowhere';
      expect(backLink('stats').target).toBe('stats');
    });
  });

  describe('readAlbumFromUrl', () => {
    it('reads artist and album', () => {
      window.location.hash = '#album?artist=Weezer&album=Pinkerton&from=stats';
      expect(readAlbumFromUrl()).toEqual({
        artist: 'Weezer',
        album: 'Pinkerton',
      });
    });

    it('is undefined with neither, and null when one is missing', () => {
      window.location.hash = '#album?from=stats';
      expect(readAlbumFromUrl()).toBeUndefined();

      window.location.hash = '#album?artist=Weezer';
      expect(readAlbumFromUrl()).toBeNull();
    });
  });
});
