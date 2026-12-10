type Meta = { date: string; id: string; updatedAt: string; storyCount: number; path: string };
type Story = { id: string; updatedAt?: string; publishedAt: string };

export function dayVersion(metas: Meta[]) {
  return JSON.stringify(metas.map(m => [m.id, m.updatedAt, m.storyCount]));
}

export function openingIndex(stories: Story[], linked: string | undefined, switchingDay: boolean, saved: string | null) {
  const id = linked || (switchingDay ? null : saved);
  return Math.max(0, stories.findIndex(story => story.id === id));
}

export function changesSince(before: Story[], after: Story[]) {
  const versions = new Map(before.map(s => [s.id, s.updatedAt || s.publishedAt]));
  const added = after.filter(s => !versions.has(s.id));
  const updated = after.filter(s => versions.has(s.id) && versions.get(s.id) !== (s.updatedAt || s.publishedAt));
  return { added, updated };
}

export async function refreshDay(previous: Meta[], next: Meta[], editions: Map<string, any>,
  load: (path: string) => Promise<any>) {
  if (!next.length || dayVersion(previous) === dayVersion(next)) return null;
  const result = new Map<string, any>();
  for (const meta of next) {
    const old = previous.find(item => item.id === meta.id);
    const edition = old && dayVersion([old]) === dayVersion([meta])
      ? editions.get(meta.id) : await load(meta.path);
    if (edition?.id !== meta.id || edition.updatedAt !== meta.updatedAt ||
        !Array.isArray(edition.stories) || edition.stories.length !== meta.storyCount) {
      throw Error('Edition and archive are out of sync');
    }
    result.set(meta.id, edition);
  }
  return result;
}

export function watchFeed(check: () => Promise<void>) {
  let busy = false;
  const poll = async () => {
    if (document.hidden || busy) return;
    busy = true;
    try { await check(); }
    catch { /* Keep the current edition and retry on the next check. */ }
    finally { busy = false; }
  };
  window.setInterval(poll, 5 * 60_000);
  document.addEventListener('visibilitychange', poll);
  window.addEventListener('online', poll);
  window.addEventListener('pageshow', event => { if (event.persisted) void poll(); });
}
