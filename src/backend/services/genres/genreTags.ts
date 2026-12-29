import { DiscogsGenre } from '../../../shared/utils/genres';

export interface ArtistTag {
  name: string;
  /** Last.fm's 0-100 strength */
  count: number;
}

const FOLK = 'Folk, World, & Country';
const SOUL = 'Funk / Soul';

/**
 * Last.fm tags as Discogs genres. The first pattern that matches decides, so
 * a more particular name comes before the word inside it ("trip-hop" and
 * "rap metal" before "rap", "dubstep" before "dub", "rhythm and blues"
 * before "blues").
 */
const TAG_GENRES: Array<[RegExp, DiscogsGenre[]]> = [
  // Kinds of rock named after another genre
  [
    /(roots|funk|comedy|dance|symphonic|baroque|chamber|orchestral|disco).?(rock|punk|metal|pop)|rock.?opera/,
    ['Rock'],
  ],
  [/comedy|stand.?up|podcast|spoken word|audiobook|talk radio/, ['Non-Music']],
  [/children|kids music/, ["Children's"]],
  [/soundtrack|\bscore\b|musicals?\b|show ?tunes/, ['Stage & Screen']],
  [/trip.?hop/, ['Electronic']],
  [/rap.?(metal|rock|core)|nu.?metal/, ['Rock']],
  [
    /hip.?hop|\brap\b|rapper|boom.?bap|turntabl|grime|horrorcore|g-funk|\btrap\b/,
    ['Hip Hop'],
  ],
  [/ska.?punk|electro.?punk|folk.?punk|folk.?metal/, ['Rock']],
  [/rhythm (and|&|n) blues|\br ?(&|and|n) ?b\b|\brnb\b/, [SOUL]],
  [/soul.?jazz|jazz.?(funk|fusion)|\bjazz|be.?bop|\bswing\b/, ['Jazz']],
  [/blues.?rock/, ['Rock', 'Blues']],
  [/blues/, ['Blues']],
  [/\bsoul\b|soulful|motown|\bfunk|disco|gospel|doo.?wop/, [SOUL]],
  [/indietronica|electronic rock|electro.?rock/, ['Electronic', 'Rock']],
  [/synth.?pop|electro.?pop/, ['Electronic', 'Pop']],
  [
    /electro|techno|house\b|ambient|\bidm\b|dubstep|drum (and|&|n) bass|dnb|jungle|breakbeat|breaks|downtempo|chill.?out|chillwave|synthwave|trance|\bdance\b|\bedm\b|glitch|garage house|uk garage|big beat|vaporwave|industrial$/,
    ['Electronic'],
  ],
  [
    /\blatin|salsa|bossa|samba|\bmpb\b|cumbia|reggaeton|tango|flamenco/,
    ['Latin'],
  ],
  [/reggae|\bdub\b|\bska\b|dancehall|rocksteady/, ['Reggae']],
  [/classical|orchestra|baroque|opera\b|symphon|chamber music/, ['Classical']],
  [/brass band|marching band|military/, ['Brass & Military']],
  [/alt.?country|country.?rock|cowpunk/, ['Rock', FOLK]],
  [/indie.?folk|folk.?rock/, ['Rock', FOLK]],
  [
    /folk|country|americana|bluegrass|celtic|world music|\bworld\b|afrobeat|honky.?tonk/,
    [FOLK],
  ],
  [/indie.?pop|dream.?pop|power.?pop|pop.?rock|pop.?punk|brit.?pop/, ['Rock']],
  [
    /\brock|punk|metal|grunge|shoegaze|\bemo\b|hardcore|\bindie|alternative|new wave|lo-?fi|slowcore|psychedel|\bnoise|garage|stoner/,
    ['Rock'],
  ],
  [/\bpop\b|k-?pop|j-?pop|teen pop/, ['Pop']],
];

/** Tags weaker than this say nothing */
const MIN_COUNT = 10;

/**
 * The genres of an artist by their Last.fm tags: every tag at least half as
 * strong as the strongest one, or, when none of those is a genre, the
 * strongest tag that is. Sorted by name; empty when the tags name no genre.
 */
export function genresFromTags(tags: ArtistTag[]): DiscogsGenre[] {
  const strongest = Math.max(0, ...tags.map(tag => tag.count));
  const known = tags
    .filter(tag => tag.count >= MIN_COUNT)
    .map(tag => ({
      count: tag.count,
      genres: TAG_GENRES.find(([pattern]) =>
        pattern.test(tag.name.toLowerCase())
      )?.[1],
    }))
    .filter(
      (tag): tag is { count: number; genres: DiscogsGenre[] } =>
        tag.genres !== undefined
    )
    .sort((a, b) => b.count - a.count);
  const strong = known.filter(tag => tag.count >= strongest / 2);
  const used = strong.length > 0 ? strong : known.slice(0, 1);
  return Array.from(new Set(used.flatMap(tag => tag.genres))).sort();
}
