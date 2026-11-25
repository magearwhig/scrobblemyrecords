import { CrateAlbumResult } from '../../../shared/types';
import { currentPage, openRecord } from '../../utils/detailLinks';

/**
 * Open Release Details for an album's witness copy (the copy that matched the
 * crate's copy-level rules, plan section 4.3), coming back to `from`.
 */
export function openCrateRelease(album: CrateAlbumResult, from: string): void {
  const witness =
    album.copies.find(copy => copy.releaseId === album.witnessReleaseId) ??
    album.copies[0];
  const releaseId = witness?.releaseId ?? album.witnessReleaseId;
  const here = currentPage();
  openRecord(
    {
      id: releaseId,
      title: witness?.title ?? album.album,
      artist: witness?.artist ?? album.artist,
      owned: true,
    },
    { cameFrom: here.from === from ? here : { from } }
  );
}
