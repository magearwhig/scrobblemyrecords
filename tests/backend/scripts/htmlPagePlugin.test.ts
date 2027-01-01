// eslint-disable-next-line @typescript-eslint/no-var-requires
const { renderPage } = require('../../../scripts/html-page-plugin.js') as {
  renderPage: (
    template: string,
    options: { values: Record<string, unknown>; scripts: string[] }
  ) => string;
};

const TEMPLATE =
  '<html><head><meta content="http://*:<%= backendPort %>"></head><body></body></html>';

describe('html page plugin', () => {
  it('fills in values and loads the scripts in order, before </head>', () => {
    expect(
      renderPage(TEMPLATE, {
        values: { backendPort: 6969 },
        scripts: ['/runtime.js', '/main.js'],
      })
    ).toBe(
      '<html><head><meta content="http://*:6969">' +
        '<script defer src="/runtime.js"></script>' +
        '<script defer src="/main.js"></script>' +
        '</head><body></body></html>'
    );
  });

  it('fails the build on a value it was not given', () => {
    expect(() => renderPage(TEMPLATE, { values: {}, scripts: [] })).toThrow(
      'backendPort'
    );
  });

  it('fails the build when the page has no </head>', () => {
    expect(() => renderPage('<html>', { values: {}, scripts: [] })).toThrow(
      '</head>'
    );
  });
});
