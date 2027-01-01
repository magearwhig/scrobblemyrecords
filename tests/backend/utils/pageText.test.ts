import { pageText } from '../../../src/backend/utils/pageText';

const PAGE = `
  <html><head><title>Shop</title><style>.a{}</style></head><body>
    <script>var hidden = 1;</script><noscript>Turn on JavaScript</noscript>
    <p class="intro">Drum &amp; bass<p>Caf&eacute;
    <div id="grid">
      <a href="/r/1">Real <b>Album</b></a> $25
      <ul><li>One<li>Two</ul>
    </div>
    <!-- a comment -->
  </body></html>`;

describe('pageText', () => {
  it('returns the page text, one trimmed line per line, without scripts', () => {
    expect(pageText(PAGE, undefined, 1000)).toBe(
      'Drum & bassCafé\nReal Album $25\nOneTwo'
    );
  });

  it('returns only the text a selector matches', () => {
    expect(pageText(PAGE, '#grid', 1000)).toBe('Real Album $25\nOneTwo');
    expect(pageText(PAGE, '#grid li', 1000)).toBe('OneTwo');
  });

  it.each(['.missing', '[[not a selector'])(
    'falls back to the whole page for %s',
    selector => {
      expect(pageText(PAGE, selector, 1000)).toBe(
        pageText(PAGE, undefined, 1000)
      );
    }
  );

  it('cuts the text at the limit', () => {
    expect(pageText(PAGE, '#grid', 4)).toBe('Real');
  });

  it('copes with a very deeply nested page', () => {
    const deep = `${'<div>'.repeat(50_000)}Deep Album`;
    expect(pageText(deep, undefined, 1000)).toBe('Deep Album');
  });
});
