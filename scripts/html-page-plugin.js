/**
 * Webpack plugin that writes the app's index.html: fills in `<%= name %>`
 * values in the template and loads the entry's scripts. Replaces
 * html-webpack-plugin, whose own dependencies have advisories with no fix.
 */
/* global require, module */
const fs = require('fs');
const path = require('path');

/** The finished page */
function renderPage(template, { values, scripts }) {
  const page = template.replace(/<%=\s*(\w+)\s*%>/g, (_, name) => {
    if (!(name in values)) throw new Error(`No value for ${name} in the page`);
    return String(values[name]);
  });
  const head = page.indexOf('</head>');
  if (head === -1) throw new Error('The page template has no </head>');
  const tags = scripts.map(src => `<script defer src="${src}"></script>`);
  return page.slice(0, head) + tags.join('') + page.slice(head);
}

class HtmlPagePlugin {
  /** options: { template, filename, values } */
  constructor(options) {
    this.options = options;
  }

  apply(compiler) {
    const { Compilation, WebpackError, sources } = compiler.webpack;
    const template = path.resolve(compiler.context, this.options.template);
    compiler.hooks.thisCompilation.tap('HtmlPagePlugin', compilation => {
      compilation.hooks.processAssets.tap(
        {
          name: 'HtmlPagePlugin',
          // Before webpack settles content hashes, which it then also
          // updates in this page
          stage: Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_INLINE,
        },
        () => {
          compilation.fileDependencies.add(template);
          const scripts = [...compilation.entrypoints.values()]
            .flatMap(entry => entry.getFiles())
            .filter(
              file => file.endsWith('.js') && !file.includes('.hot-update.')
            )
            .map(file => `${compilation.outputOptions.publicPath}${file}`);
          try {
            const page = renderPage(fs.readFileSync(template, 'utf8'), {
              values: this.options.values,
              scripts: [...new Set(scripts)],
            });
            compilation.emitAsset(
              this.options.filename,
              new sources.RawSource(page)
            );
          } catch (error) {
            compilation.errors.push(new WebpackError(error.message));
          }
        }
      );
    });
  }
}

module.exports = { HtmlPagePlugin, renderPage };
