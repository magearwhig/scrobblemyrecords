// eslint-disable-next-line @typescript-eslint/no-var-requires
const { auditProblems } = require('../../../scripts/audit-check.js') as {
  auditProblems: (
    report: unknown,
    allowed: Array<{ id: string; until: string; why: string }>,
    today: string,
    options?: { everySeverity?: boolean }
  ) => string[];
};

const report = (...advisories: Array<[string, string, string]>) => ({
  auditReportVersion: 2,
  vulnerabilities: Object.fromEntries(
    advisories.map(([name, severity, ghsa]) => [
      name,
      {
        name,
        severity,
        via: [
          {
            title: `${name} problem`,
            severity,
            url: `https://github.com/advisories/${ghsa}`,
          },
          'some-parent',
        ],
      },
    ])
  ),
});

const allowed = [
  { id: 'GHSA-aaaa', until: '2027-01-21', why: 'waiting for a release' },
];

describe('audit check', () => {
  it('passes when every high advisory is allowed until later', () => {
    expect(
      auditProblems(
        report(
          ['domutils', 'high', 'GHSA-aaaa'],
          ['css-what', 'moderate', 'GHSA-bbbb']
        ),
        allowed,
        '2026-12-22'
      )
    ).toEqual([]);
  });

  it('fails on a high or critical advisory that is not allowed', () => {
    expect(
      auditProblems(
        report(['axios', 'critical', 'GHSA-cccc']),
        allowed,
        '2026-12-22'
      )
    ).toEqual(['axios (critical): axios problem GHSA-cccc']);
  });

  it('fails on any severity before a push', () => {
    expect(
      auditProblems(
        report(
          ['domutils', 'high', 'GHSA-aaaa'],
          ['css-what', 'moderate', 'GHSA-bbbb']
        ),
        allowed,
        '2026-12-22',
        { everySeverity: true }
      )
    ).toEqual(['css-what (moderate): css-what problem GHSA-bbbb']);
  });

  it('fails once an allowance has expired', () => {
    expect(
      auditProblems(
        report(['domutils', 'high', 'GHSA-aaaa']),
        allowed,
        '2027-01-22'
      )
    ).toEqual([
      'domutils (high): domutils problem GHSA-aaaa (allowed until 2027-01-21: waiting for a release; check again)',
    ]);
  });

  it("fails when npm didn't give an audit report", () => {
    expect(
      auditProblems(
        { message: 'audit unavailable', statusCode: 503 },
        allowed,
        '2026-12-22'
      )
    ).toEqual([
      'npm audit gave no report: {"message":"audit unavailable","statusCode":503}',
    ]);
  });
});
