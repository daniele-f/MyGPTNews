import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCache, parseCache } from '../scripts/lib/duplicate-cache';

const first = { path: 'data/editions/a.json', sha: 'a' };
const second = { path: 'data/editions/b.json', sha: 'b' };
const files = [first, second];
const read = ({ sha }) => ({ stories: [{ id: sha, sourceUrl: `https://EXAMPLE.org/${sha}/?utm_source=x&ref=1#top` }] });
const cold = buildCache(files, 'v1', undefined, read);

test('warm cache preserves IDs and canonical URLs without reading editions', () => {
  const warm = buildCache(files, 'v1', parseCache(JSON.stringify(cold)), () => assert.fail('unexpected read'));
  assert.deepEqual(warm, cold);
  assert.deepEqual(warm.editions[first.path].stories, [['a', 'https://example.org/a?ref=1']]);
});

test('read changed and new blobs only and drop deleted paths', () => {
  const changed = { ...second, sha: 'c' };
  const added = { path: 'data/editions/d.json', sha: 'd' };
  const reads: string[] = [];
  const next = buildCache([first, changed, added], 'v1', cold, file => {
    reads.push(file.sha);
    return read(file);
  });
  assert.deepEqual(reads, ['c', 'd']);
  assert.deepEqual(next, buildCache([first, changed, added], 'v1', undefined, read));
  assert.deepEqual(Object.keys(buildCache([second], 'v1', cold, read).editions), [second.path]);
});

test('bad format, missing pairs and normalizer changes cause direct reads', () => {
  for (const raw of ['', '{', 'null', '{"version":2,"editions":{}}']) {
    assert.equal(parseCache(raw), undefined);
  }
  const broken = structuredClone(cold);
  broken.editions[first.path].stories = [];
  broken.editions[second.path].stories[0][1] = '';
  assert.deepEqual(buildCache(files, 'v1', broken, read), cold);
  assert.deepEqual(buildCache(files, 'v2', broken, read), { ...cold, normalizer: 'v2' });
  assert.throws(() => buildCache(files, 'v2', cold, () => { throw new Error('unreadable'); }), /unreadable/);
});
