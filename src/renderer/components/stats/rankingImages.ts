/** Covers and artist photos for ranking rows, from the batch image endpoints */

import { AlbumPlayCount, ArtistPlayCount } from '../../../shared/types';
import { imagesApi } from '../../services/statsApi';
import { createLogger } from '../../utils/logger';

const logger = createLogger('rankingImages');

/** Album covers from the batch image endpoint, keyed lowercase */
export async function withAlbumCovers(
  albums: AlbumPlayCount[]
): Promise<AlbumPlayCount[]> {
  if (albums.length === 0) return albums;
  try {
    const res = await imagesApi.batchGetAlbumCovers(
      albums.map(a => ({ artist: a.artist, album: a.album }))
    );
    if (res.success && res.data) {
      return albums.map(album => {
        const key = `${album.artist.toLowerCase().trim()}|${album.album.toLowerCase().trim()}`;
        const coverUrl = res.data![key];
        return coverUrl ? { ...album, coverUrl } : album;
      });
    }
  } catch (err) {
    logger.error('Failed to fetch album images', err);
  }
  return albums;
}

/** Artist photos from the batch image endpoint, keyed lowercase */
export async function withArtistImages(
  artists: ArtistPlayCount[]
): Promise<ArtistPlayCount[]> {
  if (artists.length === 0) return artists;
  try {
    const res = await imagesApi.batchGetArtistImages(
      artists.map(a => a.artist)
    );
    if (res.success && res.data) {
      return artists.map(artist => {
        const imageUrl = res.data![artist.artist.toLowerCase().trim()];
        return imageUrl ? { ...artist, imageUrl } : artist;
      });
    }
  } catch (err) {
    logger.error('Failed to fetch artist images', err);
  }
  return artists;
}
