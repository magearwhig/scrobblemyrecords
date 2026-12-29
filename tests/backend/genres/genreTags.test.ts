import { genresFromTags } from '../../../src/backend/services/genres/genreTags';

const tags = (...list: Array<[string, number]>) =>
  list.map(([name, count]) => ({ name, count }));

describe('genresFromTags', () => {
  it.each([
    ['Hip-Hop', ['Hip Hop']],
    ['underground hip hop', ['Hip Hop']],
    ['jazz rap', ['Hip Hop']],
    ['trip-hop', ['Electronic']],
    ['rap metal', ['Rock']],
    ['indie rock', ['Rock']],
    ['rnb', ['Funk / Soul']],
    ['rhythm and blues', ['Funk / Soul']],
    ['blues', ['Blues']],
    ['dubstep', ['Electronic']],
    ['dub', ['Reggae']],
    ['ska punk', ['Rock']],
    ['stand-up comedy', ['Non-Music']],
    ['country', ['Folk, World, & Country']],
    ['soundtrack', ['Stage & Screen']],
    ['reggaeton', ['Latin']],
    ['roots rock', ['Rock']],
    ['roots reggae', ['Reggae']],
    ['baroque pop', ['Rock']],
    ['rock opera', ['Rock']],
    ['symphonic metal', ['Rock']],
    ['dance-punk', ['Rock']],
    ['funk rock', ['Rock']],
    ['comedy rock', ['Rock']],
  ])('%s is %j', (name, genres) => {
    expect(genresFromTags(tags([name, 100]))).toEqual(genres);
  });

  it('counts only tags at least half as strong as the strongest', () => {
    expect(
      genresFromTags(
        tags(
          ['breakbeat', 100],
          ['electronic', 71],
          ['breaks', 28],
          ['Hip-Hop', 27]
        )
      )
    ).toEqual(['Electronic']);
    expect(genresFromTags(tags(['soul', 100], ['Hip-Hop', 60]))).toEqual([
      'Funk / Soul',
      'Hip Hop',
    ]);
  });

  it('uses the strongest tag it knows when the strong ones say nothing', () => {
    expect(
      genresFromTags(
        tags(['seen live', 100], ['british', 80], ['punk', 30], ['jazz', 12])
      )
    ).toEqual(['Rock']);
  });

  it('knows nothing from noise', () => {
    expect(genresFromTags(tags(['seen live', 100], ['punk', 4]))).toEqual([]);
    expect(genresFromTags([])).toEqual([]);
  });
});
