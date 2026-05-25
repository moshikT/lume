#!/usr/bin/env node
import { parseArgs } from 'node:util';
import path from 'node:path';
import { runOnce } from './run.js';

const HELP = [
  'lume — open-source SEO + GEO + site-speed audit runner',
  '',
  'Usage:',
  '  lume run --config <path> [--repo-root <path>] [--date YYYY-MM-DD] [--dry-run]',
  '  lume help',
  '',
  'run options:',
  '  --config       Path to lume.config.json (required).',
  '  --repo-root    Where artifacts are written. Defaults to the directory of --config.',
  '  --date         Override artifact date (YYYY-MM-DD). Default: today in config tz.',
  '  --dry-run      Compute everything but skip writing artifact files.',
  '',
  'Examples:',
  '  lume run --config ./lume.config.json',
  '',
].join('\n');

async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv[0] === 'help' || argv[0] === '--help' || argv[0] === '-h') {
    process.stdout.write(HELP);
    process.exit(argv.length ? 0 : 1);
  }

  const subcommand = argv[0];
  const rest = argv.slice(1);

  try {
    if (subcommand === 'run') {
      const summary = await handleRun(rest);
      process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
      process.exit(0);
    }
    process.stderr.write(`lume: unknown command "${subcommand}"\n${HELP}`);
    process.exit(2);
  } catch (e) {
    process.stderr.write(`lume ${subcommand} failed: ${e.message}\n`);
    if (e.details) process.stderr.write(JSON.stringify(e.details, null, 2) + '\n');
    if (process.env.LUME_DEBUG && e.stack) process.stderr.write(e.stack + '\n');
    process.exit(1);
  }
}

async function handleRun(rest) {
  const { values } = parseArgs({
    args: rest,
    options: {
      config: { type: 'string', short: 'c' },
      'repo-root': { type: 'string' },
      date: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
    strict: true,
    allowPositionals: false,
  });

  if (!values.config) {
    throw new Error('--config is required');
  }

  const configPath = path.resolve(values.config);
  const repoRoot = values['repo-root'] ? path.resolve(values['repo-root']) : path.dirname(configPath);

  return runOnce({
    configPath,
    repoRoot,
    artifactDate: values.date,
    dryRun: values['dry-run'],
  });
}

main();
