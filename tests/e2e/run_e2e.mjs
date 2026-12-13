#!/usr/bin/env gjs -m
import System from 'system';

const TIER_MODULES = {
  1: './tier1_features.mjs',
  2: './tier2_boundaries.mjs',
  3: './tier3_combinations.mjs',
  4: './tier4_scenarios.mjs',
};

function exitWith(code) {
  if (typeof imports !== 'undefined' && imports.system && typeof imports.system.exit === 'function') {
    imports.system.exit(code);
  }
  System.exit(code);
}

function parseCliArgs(argv) {
  let tierArg = 'all';
  let verbose = false;
  let json = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tier' && i + 1 < argv.length) {
      tierArg = String(argv[++i]).trim().toLowerCase();
    } else if (a.startsWith('--tier=')) {
      tierArg = a.slice('--tier='.length).trim().toLowerCase();
    } else if (a === '--verbose' || a === '-v') {
      verbose = true;
    } else if (a === '--json') {
      json = true;
    } else if (a === '--help' || a === '-h') {
      print('Usage: gjs -m tests/e2e/run_e2e.mjs [--tier 1|2|3|4|all] [--verbose] [--json]');
      exitWith(0);
    } else {
      printerr(`Unknown argument: ${a}`);
      exitWith(1);
    }
  }

  let selectedTiers;
  if (tierArg === 'all') {
    selectedTiers = [1, 2, 3, 4];
  } else if (/^[1-4]$/.test(tierArg)) {
    selectedTiers = [Number(tierArg)];
  } else {
    printerr(`Invalid --tier value "${tierArg}". Expected 1, 2, 3, 4, or all.`);
    exitWith(1);
  }

  return { selectedTiers, verbose, json };
}

function padRight(str, width) {
  const s = String(str);
  return s.length >= width ? s : s + ' '.repeat(width - s.length);
}

function padLeft(str, width) {
  const s = String(str);
  return s.length >= width ? s : ' '.repeat(width - s.length) + s;
}

async function main() {
  const args = typeof ARGV !== 'undefined' ? ARGV : [];
  const { selectedTiers, verbose, json } = parseCliArgs(args);

  const tierReports = [];
  let loadErrorCount = 0;

  for (const tierNum of selectedTiers) {
    const modPath = TIER_MODULES[tierNum];
    try {
      const mod = await import(modPath);
      if (typeof mod.runTier !== 'function') {
        throw new Error(`Module ${modPath} does not export runTier()`);
      }
      const report = await mod.runTier();
      if (!report || !Array.isArray(report.results)) {
        throw new Error(`Tier ${tierNum} runTier() returned invalid report shape`);
      }
      tierReports.push(report);
    } catch (err) {
      loadErrorCount++;
      tierReports.push({
        tier: tierNum,
        name: `Tier ${tierNum} (Load/Execution Error)`,
        results: [
          {
            id: `T${tierNum}-RUNNER-ERR`,
            name: `Import & execute ${modPath}`,
            passed: false,
            error: err && err.message ? err.message : String(err),
          },
        ],
      });
    }
  }

  if (json) {
    print(JSON.stringify({ tiers: tierReports }, null, 2));
    const allOk =
      loadErrorCount === 0 &&
      tierReports.every((t) => t.results.length > 0 && t.results.every((r) => r.passed));
    exitWith(allOk ? 0 : 1);
    return;
  }

  let totalPassed = 0;
  let totalFailed = 0;

  for (const report of tierReports) {
    const tPass = report.results.filter((r) => r.passed).length;
    const tFail = report.results.length - tPass;
    totalPassed += tPass;
    totalFailed += tFail;

    print(`\n=== Tier ${report.tier}: ${report.name} (${tPass}/${report.results.length} passed) ===`);
    for (const r of report.results) {
      if (!r.passed || verbose) {
        const tag = r.passed ? 'PASS' : 'FAIL';
        const errSuffix = !r.passed && r.error ? ` — ${r.error}` : '';
        print(`  [${tag}] ${r.id}: ${r.name}${errSuffix}`);
      }
    }
  }

  print('\n+------+------------------------------------------+--------+--------+-------+--------+');
  print('| Tier | Name                                     | Passed | Failed | Total | Status |');
  print('+------+------------------------------------------+--------+--------+-------+--------+');
  for (const report of tierReports) {
    const tPass = report.results.filter((r) => r.passed).length;
    const tFail = report.results.length - tPass;
    const tTotal = report.results.length;
    const status = tFail === 0 && tTotal > 0 ? 'PASS' : 'FAIL';
    print(
      `| ${padLeft(report.tier, 4)} | ${padRight(report.name, 40).slice(0, 40)} | ${padLeft(tPass, 6)} | ${padLeft(tFail, 6)} | ${padLeft(tTotal, 5)} | ${padRight(status, 6)} |`
    );
  }
  print('+------+------------------------------------------+--------+--------+-------+--------+');
  const totalAll = totalPassed + totalFailed;
  const overallPass = loadErrorCount === 0 && totalAll > 0 && totalFailed === 0;
  print(
    `OVERALL: ${totalPassed}/${totalAll} passed, ${totalFailed} failed — ${overallPass ? 'PASS' : 'FAIL'}`
  );

  exitWith(overallPass ? 0 : 1);
}

main();
