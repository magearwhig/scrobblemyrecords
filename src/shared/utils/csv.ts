/**
 * CSV text (RFC 4180): cells with a comma, quote or line break are quoted,
 * quotes doubled, rows ended with CRLF. A cell starting with = + - or @ is
 * prefixed with ' so spreadsheets don't run it as a formula.
 */
export function toCsv(
  rows: ReadonlyArray<ReadonlyArray<string | number>>
): string {
  return rows
    .map(row =>
      row
        .map(cell => {
          let text = String(cell);
          if (/^[=+\-@]/.test(text)) text = `'${text}`;
          return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(',')
    )
    .map(line => `${line}\r\n`)
    .join('');
}
