import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { buildCache, parseCache } from './lib/duplicate-cache';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });
const files = git('ls-tree', '-rz', 'HEAD', '--', 'data/editions/').split('\0')
  .filter(line => line.endsWith('.json')).map(line => {
    const match = /^100644 blob ([0-9a-f]{40})\t(.+)$/.exec(line);
    if (!match) throw new Error(`Unexpected edition entry: ${line}`);
    return { path: match[2], sha: match[1] };
  });
if (!files.length) throw new Error('No editions found');

const normalizer = git('rev-parse', 'HEAD:scripts/lib/url.ts').trim();
const previous = parseCache(readFileSync(0, 'utf8'));
const cache = buildCache(files, normalizer, previous, file => JSON.parse(git('cat-file', 'blob', file.sha)));
process.stdout.write(JSON.stringify(cache) + '\n');
