import { normalizeUrl } from './url';

type Edition = { path: string, sha: string };
type Entry = { sha: string, count: number, stories: [string, string][] };
type Cache = { version: 1, normalizer: string, editions: Record<string, Entry> };

export function parseCache(raw: string): Cache | undefined {
  try {
    const cache = JSON.parse(raw);
    if (cache?.version === 1 && cache.editions && typeof cache.editions === 'object') return cache;
  } catch {
    // A missing or truncated cache is a cold start.
  }
}

function validPair(pair: unknown): pair is [string, string] {
  return Array.isArray(pair) && pair.length === 2 &&
    typeof pair[0] === 'string' && !!pair[0].trim() &&
    typeof pair[1] === 'string' && /^https?:\/\//.test(pair[1]);
}

export function buildCache(files: Edition[], normalizer: string, previous: Cache | undefined,
  read: (file: Edition) => { stories: { id: string, sourceUrl: string }[] }): Cache {
  const editions: Cache['editions'] = {};
  for (const file of files) {
    const cached = previous?.normalizer === normalizer ? previous.editions[file.path] : undefined;
    if (cached?.sha === file.sha && Array.isArray(cached.stories) &&
        cached.count === cached.stories.length && cached.count > 0 && cached.stories.every(validPair)) {
      editions[file.path] = cached;
      continue;
    }
    const stories = read(file).stories.map(({ id, sourceUrl }): [string, string] => [id, normalizeUrl(sourceUrl)]);
    if (!stories.length || !stories.every(validPair)) throw new Error(`Invalid stories in ${file.path}`);
    editions[file.path] = { sha: file.sha, count: stories.length, stories };
  }
  return { version: 1, normalizer, editions };
}
