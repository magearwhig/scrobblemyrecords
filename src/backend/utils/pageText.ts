import { selectAll } from 'css-select';
import type { AnyNode } from 'domhandler';
import { removeElement, textContent } from 'domutils';
import { parse } from 'parse5';
import { adapter } from 'parse5-htmlparser2-tree-adapter';

/** Elements whose content isn't text a visitor reads */
const NOISE = 'script, style, noscript, svg, iframe';

/**
 * The readable text of a web page: one trimmed line per line of text, no
 * blank lines. With a CSS selector, only what it matches; the whole page when
 * it matches nothing or isn't valid.
 */
export function pageText(
  html: string,
  selector: string | undefined,
  maxLength: number
): string {
  const document = parse(html, { treeAdapter: adapter });
  selectAll(NOISE, document).forEach(removeElement);

  let scope: AnyNode[] = [];
  if (selector) {
    try {
      scope = selectAll(selector, document);
    } catch {
      // Not a valid selector: use the whole page
    }
  }
  if (scope.length === 0) scope = selectAll('body', document);

  return textContent(scope)
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, maxLength);
}
