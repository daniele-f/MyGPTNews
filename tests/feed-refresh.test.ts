import test from 'node:test';
import assert from 'node:assert/strict';
import { changesSince, dayVersion, openingIndex, refreshDay, watchFeed } from '../src/js/feed-refresh';
import { storedStoryForDay } from '../src/js/state';

const date = '2026-12-10';
const before = [{ id: 'a', publishedAt: '2' }, { id: 'b', publishedAt: '1' }];
const meta = { date, id: 'day', updatedAt: '2', storyCount: 2, path: 'day.json' };
const editions = new Map([[meta.id, { ...meta, stories: before }]]);

test('resume only the same revision, with day switches and shared links taking priority', () => {
  const saved = JSON.stringify({ date, storyId: 'b', version: dayVersion([meta]) });
  const resume = storedStoryForDay(saved, date, dayVersion([meta]));
  assert.equal(openingIndex(before, undefined, false, resume), 1);
  assert.equal(openingIndex(before, undefined, true, resume), 0);
  assert.equal(openingIndex(before, 'b', true, null), 1);
  assert.equal(openingIndex(before, undefined, false, 'deleted'), 0);
  assert.equal(storedStoryForDay(saved, date, dayVersion([{ ...meta, updatedAt: '3' }])), null);
  assert.equal(storedStoryForDay(saved, '2026-12-11', dayVersion([meta])), null);
});

test('same-day updates distinguish new IDs from revisions and keep selection by ID', async () => {
  const updated = [{ id: 'c', publishedAt: '4' }, { ...before[1], updatedAt: '3' }, before[0]];
  const next = { ...meta, storyCount: 3, updatedAt: '4' };
  const result = await refreshDay([meta], [next], editions, async () => ({ ...next, stories: updated }));
  assert.deepEqual(changesSince(before, result!.get(meta.id).stories), { added: [updated[0]], updated: [updated[1]] });
  assert.equal(openingIndex(updated, undefined, false, 'a'), 2);
  assert.deepEqual(changesSince(updated, updated), { added: [], updated: [] });
});

test('a new calendar day leaves the previous edition intact without fetching it', async () => {
  const archive = [{ ...meta, date: '2026-12-11', id: 'tomorrow' }, meta];
  assert.equal(await refreshDay([meta], archive.filter(m => m.date === date), editions, async () => assert.fail()), null);
});

test('network failures and stale responses do not consume an update', async () => {
  const next = { ...meta, updatedAt: '3' };
  const check = (load: () => Promise<any>) => refreshDay([meta], [next], editions, load);
  await assert.rejects(check(async () => { throw Error('offline'); }), /offline/);
  await assert.rejects(check(async () => editions.get(meta.id)), /out of sync/);
  assert.equal((await check(async () => ({ ...next, stories: before })))!.get(meta.id).updatedAt, '3');
  assert.equal(editions.get(meta.id)?.updatedAt, '2');
});

test('poll every five minutes, skip hidden and overlapping checks, retry on reconnect', async t => {
  const events = new Map<string, () => Promise<void>>();
  const listen = (name, fn) => events.set(name, fn);
  const doc = { hidden: true, addEventListener: listen };
  const win = { addEventListener: listen, setInterval: (fn, ms) => listen(String(ms), fn) };
  Object.assign(globalThis, { document: doc, window: win });
  t.after(() => { Reflect.deleteProperty(globalThis, 'document'); Reflect.deleteProperty(globalThis, 'window'); });
  let calls = 0;
  watchFeed(async () => { if (++calls === 1) throw Error('offline'); });
  await events.get('300000')!();
  assert.equal(calls, 0);
  doc.hidden = false;
  await Promise.all([events.get('visibilitychange')!(), events.get('online')!()]);
  assert.equal(calls, 1);
  await events.get('online')!();
  assert.equal(calls, 2);
});
