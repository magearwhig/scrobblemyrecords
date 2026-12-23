#!/usr/bin/env node
/**
 * CI's production dependency audit: `npm audit --omit=dev`, failing on any
 * high or critical advisory except the ones listed in ALLOWED, each until
 * its date. Run: node scripts/audit-check.js
 */
/* global require, module, process, console */
const { execFileSync } = require('child_process');

/**
 * Advisories with no fix to install yet. Each has a date to look again: after
 * that day the audit fails until it's fixed or the date is moved.
 */
const ALLOWED = [
  // cheerio 1.2.0 (the latest) needs these parser versions; the fixed ones
  // are ESM-only majors cheerio's next release adopts. Used only by website
  // monitoring, on pages you configure. If cheerio hasn't shipped by then,
  // replace it.
  ...[
    'GHSA-42h4-gpjh-8xhf',
    'GHSA-67qx-9g9r-35qr',
    'GHSA-qx47-vpjg-465w',
    'GHSA-f3vc-4w2g-4762',
    'GHSA-5pwf-qwq7-cwxj',
    'GHSA-pvqx-4ghw-x6gp',
    'GHSA-wp8c-jm64-5g84',
    'GHSA-4x64-245j-54h4',
    'GHSA-2xp8-p559-r942',
    'GHSA-9j36-46c5-8qff',
  ].map(id => ({
    id,
    until: '2027-01-21',
    why: 'cheerio has no release with fixed domutils, css-what and parse5',
  })),
];

const BLOCKING = new Set(['high', 'critical']);

function ghsaOf(url) {
  const match = /GHSA-[\w-]+/.exec(url || '');
  return match ? match[0] : url;
}

/** What should fail the audit, from `npm audit --json` output */
function auditProblems(report, allowed, today) {
  // Anything but a version 2 report (npm 7+) is a failure, not a pass
  if (
    !report ||
    report.auditReportVersion !== 2 ||
    typeof report.vulnerabilities !== 'object' ||
    report.vulnerabilities === null
  ) {
    return [`npm audit gave no report: ${JSON.stringify(report).slice(0, 300)}`];
  }
  const allowedById = new Map(allowed.map(a => [a.id, a]));
  const problems = new Set();
  for (const vuln of Object.values(report.vulnerabilities)) {
    for (const via of vuln.via || []) {
      // A string names another vulnerable package, reported on its own
      if (typeof via !== 'object' || !BLOCKING.has(via.severity)) continue;
      const id = ghsaOf(via.url);
      const allowance = allowedById.get(id);
      const line = `${vuln.name} (${via.severity}): ${via.title} ${id}`;
      if (!allowance) problems.add(line);
      else if (today > allowance.until)
        problems.add(
          `${line} (allowed until ${allowance.until}: ${allowance.why}; check again)`
        );
    }
  }
  return [...problems];
}

function main() {
  let output;
  try {
    output = execFileSync('npm', ['audit', '--omit=dev', '--json'], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    // npm audit exits 1 when it finds anything; the report is still printed
    output = error.stdout;
    if (!output) throw error;
  }
  const report = JSON.parse(output);
  if (report.error) {
    console.error('npm audit failed:', report.error.summary || report.error);
    process.exit(2);
  }
  const today = new Date().toISOString().slice(0, 10);
  const problems = auditProblems(report, ALLOWED, today);
  if (problems.length > 0) {
    console.error('Production dependency advisories:');
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log('No high or critical production advisories (besides allowed ones).');
}

if (require.main === module) main();

module.exports = { auditProblems, ALLOWED };
