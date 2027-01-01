#!/usr/bin/env node
/**
 * Dependency audit, failing on any advisory except the ones listed in
 * ALLOWED, each until its date.
 *
 * node scripts/audit-check.js        CI: shipped packages, high and critical
 * node scripts/audit-check.js --all  before each push: every package, any severity
 */
/* global require, module, process, console */
const { execFileSync } = require('child_process');

/**
 * Advisories with no fix to install yet, as { id, until, why }. Each has a
 * date to look again: after that day the audit fails until it's fixed or the
 * date is moved. First try an update, an override in package.json or another
 * package; allow one only when none of those work.
 */
const ALLOWED = [];

const BLOCKING = new Set(['high', 'critical']);

function ghsaOf(url) {
  const match = /GHSA-[\w-]+/.exec(url || '');
  return match ? match[0] : url;
}

/** What should fail the audit, from `npm audit --json` output */
function auditProblems(
  report,
  allowed,
  today,
  { everySeverity = false } = {}
) {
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
      if (typeof via !== 'object') continue;
      if (!everySeverity && !BLOCKING.has(via.severity)) continue;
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
  const all = process.argv.includes('--all');
  // Named outright: NODE_ENV=production makes npm leave dev packages out
  const scope = all
    ? ['--include=dev', '--include=optional', '--include=peer']
    : ['--omit=dev'];
  let output;
  try {
    output = execFileSync('npm', ['audit', ...scope, '--json'], {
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
  const problems = auditProblems(report, ALLOWED, today, {
    everySeverity: all,
  });
  if (problems.length > 0) {
    console.error(`${all ? 'Dependency' : 'Production dependency'} advisories:`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(
    all
      ? 'No dependency advisories (besides allowed ones).'
      : 'No high or critical production advisories (besides allowed ones).'
  );
}

if (require.main === module) main();

module.exports = { auditProblems, ALLOWED };
