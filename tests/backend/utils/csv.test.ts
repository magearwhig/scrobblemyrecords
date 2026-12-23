import { toCsv } from '../../../src/shared/utils/csv';

describe('toCsv', () => {
  it('quotes only cells that need it, with CRLF rows', () => {
    expect(
      toCsv([
        ['Artist', 'Track', 'Plays'],
        ['Aesop Rock', 'Jazz Hands', 3],
        ['Tyler, The Creator', 'Say "Hi"', 0],
        ['A', 'Two\nLines', 1],
      ])
    ).toBe(
      'Artist,Track,Plays\r\nAesop Rock,Jazz Hands,3\r\n"Tyler, The Creator","Say ""Hi""",0\r\nA,"Two\nLines",1\r\n'
    );
  });

  it("doesn't let a cell run as a spreadsheet formula", () => {
    expect(toCsv([['=SUM(A1)', '-1', 'ok']])).toBe("'=SUM(A1),'-1,ok\r\n");
  });
});
