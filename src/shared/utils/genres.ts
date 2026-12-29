/** Discogs' genres: the names genre-filtered stats use */
export const DISCOGS_GENRES = [
  'Blues',
  'Brass & Military',
  "Children's",
  'Classical',
  'Electronic',
  'Folk, World, & Country',
  'Funk / Soul',
  'Hip Hop',
  'Jazz',
  'Latin',
  'Non-Music',
  'Pop',
  'Reggae',
  'Rock',
  'Stage & Screen',
] as const;

export type DiscogsGenre = (typeof DISCOGS_GENRES)[number];

export function isDiscogsGenre(name: unknown): name is DiscogsGenre {
  return (DISCOGS_GENRES as readonly unknown[]).includes(name);
}
