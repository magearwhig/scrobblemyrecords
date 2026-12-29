import {
  AlbumIdentifier,
  AlbumPlayCountResult,
  CollectionItem,
} from '../../shared/types';

import type { PlayIdentityService } from './playIdentity/service';

/**
 * Play counts for albums named as Discogs names them (wishlist, collection,
 * seller matches), by play identity: an owned record's plays (every version
 * that resolves to it), else the merged album, then a spelling-tolerant
 * match, under the credited artist and its Last.fm name.
 * See ListeningReadModel.discogsAlbumPlays.
 *
 * The collection is required: without it an owned record only counts plays
 * under its exact name, and disagrees with the record's own page.
 */
export async function getAlbumPlayCounts(
  albums: AlbumIdentifier[],
  deps: {
    playIdentity: Pick<PlayIdentityService, 'readModel'>;
    collection: CollectionItem[];
  }
): Promise<AlbumPlayCountResult[]> {
  const model = await deps.playIdentity.readModel(deps.collection);
  return albums.map(album => ({
    artist: album.artist,
    title: album.title,
    ...model.discogsAlbumPlays(album.artist, album.title),
  }));
}
