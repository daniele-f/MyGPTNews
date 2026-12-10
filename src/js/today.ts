import '../styles.css';
import { bindStoryShare } from './story-share';
import { changesSince, dayVersion, openingIndex, refreshDay, watchFeed } from './feed-refresh';
import { loadJson } from './data';
import { articleRoute } from './routes';
import { dailyDates, dailyStories } from './daily-feed';
import { calendarMonthView, homeView, stageView, railView, storyProgressView, dayNavigationView } from './home-view';
import { dismissSwipeHint, markRead, rememberSelectedStory, selectedStoryForDay, swipeHintDismissed } from './state';
import { resolveDayRoute } from './day-route';
import { bindStorySwipe, isEditableTarget, storyDirectionForKey, storyNavigationTarget, storyStageScrollAmountForKey, type StoryDirection } from './story-navigation';
import { developmentFixtures } from './dev-fixtures';

const app = document.querySelector('#app') as HTMLElement;
const currentBrusselsDay = () => new Intl.DateTimeFormat('en-CA', { timeZone:'Europe/Brussels', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());

try {
  const fresh = (path: string) => loadJson(path, { cache: 'no-cache', signal: AbortSignal.timeout(20000) });
  const today = currentBrusselsDay();
  const fixtures = import.meta.env.DEV ? developmentFixtures(today) : null;
  const archive: any = fixtures ? fixtures.archive : await fresh('data/archive.json');
  if (!archive.editions.length) throw Error('No gaming editions have been published yet.');
  const route = articleRoute();
  const selectedDate = resolveDayRoute(location.search, archive.editions);
  if (!selectedDate) throw Error('That edition is unavailable.');
  let dayMetas = archive.editions.filter((edition: any) => edition.date === selectedDate);
  const meta = route ? archive.editions.find((edition: any) => edition.id === route.edition) : dayMetas[0];
  if (!meta) throw Error('That edition is unavailable.');
  let editions = fixtures?.editions || new Map<string, any>(await Promise.all(dayMetas.map(async (dayMeta: any): Promise<[string, any]> => [dayMeta.id, await fresh(dayMeta.path)])));
  let stories = dailyStories(dayMetas, editions, selectedDate);
  let availableDates = dailyDates(archive.editions);
  const routeStory = route && stories.find((story: any) => story.id === route.article && story.editionId === route.edition);
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const isDateNavigation = !route && new URLSearchParams(location.search).has('date') && navigation?.type === 'navigate';
  const saved = selectedStoryForDay(selectedDate, dayVersion(dayMetas));
  let selectedIndex = openingIndex(stories, routeStory?.id, isDateNavigation, saved);
  let acknowledged = stories;
  const notice = document.createElement('button');
  notice.className = 'feed-update';
  notice.type = 'button';
  notice.hidden = true;
  let missingStory = false;
  let noticeDate = selectedDate;
  const remember = () => {
    if (!stories[selectedIndex]) return;
    markRead(stories[selectedIndex].id);
    rememberSelectedStory(selectedDate, stories[selectedIndex].id, dayVersion(dayMetas));
    if (selectedIndex === 0 && !missingStory) {
      acknowledged = stories;
      if (noticeDate === selectedDate) notice.hidden = true;
    }
  };
  app.innerHTML = homeView(stories, meta.id, meta.updatedAt, availableDates, selectedDate, today, selectedIndex);
  app.append(notice);
  remember();
  const shareDialog = bindStoryShare(app);
  const mobile = window.matchMedia('(max-width: 800px)');
  // Date links load a new document. Restore the story-stage position after rendering,
  // rather than allowing browser scroll restoration to reopen the previous reading position.
  if (isDateNavigation) {
    history.scrollRestoration = 'manual';
    requestAnimationFrame(() => {
      const stage = app.querySelector<HTMLElement>('[data-story-stage]');
      if (mobile.matches) stage?.scrollIntoView({ behavior: 'instant', block: 'start' });
      else stage?.scrollTo({ top: 0, behavior: 'instant' });
    });
  }
  const swipeHint = app.querySelector<HTMLElement>('[data-swipe-hint]');
  if (swipeHint) {
    swipeHint.hidden = swipeHintDismissed();
    swipeHint.querySelector('[data-dismiss-swipe-hint]')?.addEventListener('click', () => {
      if (swipeHint.classList.contains('is-dismissing')) return;
      dismissSwipeHint();
      swipeHint.classList.add('is-dismissing');
      // Reduced motion yields no animations; canceled animations also finish dismissal.
      void Promise.all(swipeHint.getAnimations().map(animation => animation.finished))
        .catch(() => {})
        .then(() => { swipeHint.hidden = true; });
    });
  }
  let progress = app.querySelector<HTMLElement>('[data-story-progress]');
  const progressStage = app.querySelector<HTMLElement>('[data-story-stage]');
  let progressHideTimer: number | undefined;
  const revealProgress = () => {
    if (!progress || !mobile.matches) return;
    const bounds = progressStage?.getBoundingClientRect();
    const viewportCenter = window.innerHeight / 2;
    if (!bounds || bounds.top >= viewportCenter || bounds.bottom <= viewportCenter) {
      progress.classList.remove('is-visible');
      window.clearTimeout(progressHideTimer);
      return;
    }
    progress.classList.add('is-visible');
    window.clearTimeout(progressHideTimer);
    progressHideTimer = window.setTimeout(() => progress.classList.remove('is-visible'), 5000);
  };
  const updateProgress = (index: number) => {
    if (!progress) return;
    progress.querySelectorAll<HTMLButtonElement>('[data-progress-index]').forEach(button => {
      const active = Number(button.dataset.progressIndex) === index;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    const active = progress.querySelector<HTMLElement>('.is-active');
    if (active) {
      const top = active.offsetTop;
      if (top < progress.scrollTop) progress.scrollTop = top;
      else if (top + active.offsetHeight > progress.scrollTop + progress.clientHeight) {
        progress.scrollTop = top + active.offsetHeight - progress.clientHeight;
      }
    }
    revealProgress();
  };
  app.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-progress-index]');
    if (!button) return;
    const index = Number(button.dataset.progressIndex);
    activate(index, index < selectedIndex ? 'previous' : index > selectedIndex ? 'next' : 'direct');
  });
  revealProgress();
  document.addEventListener('scroll', revealProgress, { passive: true, capture: true });
  mobile.addEventListener('change', () => { if (mobile.matches) revealProgress(); else progress?.classList.remove('is-visible'); });
  const scrollToStoryStart = (stage: HTMLElement) => {
    if (mobile.matches) {
      stage.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'start'
      });
    } else {
      stage.scrollTo({ top: 0, behavior: 'instant' });
    }
  };
  const activate = (index: number, direction: StoryDirection | 'direct' = 'direct', focusDirection?: StoryDirection) => {
    const story = stories[index];
    if (!story) return;
    const stage = app.querySelector('[data-story-stage]') as HTMLElement;
    if (!stage) return;
    const storyChanged = index !== selectedIndex;
    selectedIndex = index;
    remember();
    updateProgress(index);
    stage.innerHTML = stageView(story, meta.id, selectedIndex, stories.length);
    if (storyChanged) scrollToStoryStart(stage);
    stage.classList.remove('is-changing', 'is-moving-previous', 'is-moving-next');
    void stage.offsetWidth;
    if (direction !== 'direct') stage.classList.add(`is-moving-${direction}`);
    app.querySelectorAll('.rail-story').forEach((button: any) => button.setAttribute('aria-pressed', String(Number(button.dataset.storyIndex) === selectedIndex)));
    // Scroll only the desktop rail, never the page or the story stage.
    if (!mobile.matches) {
      const rail = app.querySelector<HTMLElement>('.rail-stories');
      const selected = rail?.querySelector<HTMLElement>('.rail-story[aria-pressed="true"]');
      if (rail && selected) {
        const railRect = rail.getBoundingClientRect();
        const selectedRect = selected.getBoundingClientRect();
        if (selectedRect.top < railRect.top) rail.scrollBy({ top: selectedRect.top - railRect.top, behavior: 'auto' });
        else if (selectedRect.bottom > railRect.bottom) rail.scrollBy({ top: selectedRect.bottom - railRect.bottom, behavior: 'auto' });
      }
    }
    if (focusDirection) stage.querySelector<HTMLButtonElement>(`[data-stage-${focusDirection}]`)?.focus();
  };
  const activateRailStory = (button: HTMLElement) => {
    const index = Number(button.dataset.storyIndex);
    activate(index, index < selectedIndex ? 'previous' : index > selectedIndex ? 'next' : 'direct');
  };
  const bindRail = () => app.querySelectorAll<HTMLElement>('.rail-story').forEach(button => {
    button.addEventListener('click', event => {
      if ((event.target as HTMLElement).closest('a')) return;
      activateRailStory(button);
    });
    button.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      activateRailStory(button);
    });
  });
  bindRail();
  const stageContainer = app.querySelector('[data-story-stage]') as HTMLElement | null;
  if (stageContainer) {
    let scrollbarHideTimer: number | undefined;
    const revealScrollbar = () => {
      stageContainer.classList.remove('is-scrollbar-idle');
      window.clearTimeout(scrollbarHideTimer);
      scrollbarHideTimer = window.setTimeout(() => stageContainer.classList.add('is-scrollbar-idle'), 2000);
    };
    ['scroll', 'pointermove', 'keydown', 'focusin'].forEach(event => stageContainer.addEventListener(event, revealScrollbar));
    revealScrollbar();
  }
  // During a mobile swipe, keep both neighboring stories in the viewport and
  // translate them with the finger. Commit only after releasing the gesture.
  let swipePreview: HTMLElement | null = null;
  let previewDirection: StoryDirection | null = null;
  let swipeSettling = false;
  const dragParts = () => ({
    current: stageContainer?.querySelector<HTMLElement>('.stage-story') || null,
    incoming: swipePreview
  });
  const clearSwipePreview = () => {
    const { current } = dragParts();
    if (current) { current.style.transform = ''; current.style.transition = ''; }
    swipePreview?.remove();
    swipePreview = null;
    previewDirection = null;
    stageContainer?.classList.remove('is-dragging');
    swipeSettling = false;
  };
  const showSwipeDrag = (dx: number) => {
    if (!stageContainer || swipeSettling) return;
    const direction: StoryDirection = dx < 0 ? 'next' : 'previous';
    const target = storyNavigationTarget(selectedIndex, stories.length, direction);
    const current = stageContainer.querySelector<HTMLElement>('.stage-story');
    if (!current) return;
    // Rail selection leaves an entrance animation on the stage. Remove it
    // before the finger-driven transform takes over.
    stageContainer.classList.remove('is-moving-previous', 'is-moving-next');
    const width = current.getBoundingClientRect().width;
    const distance = target ? dx : dx * .22;
    stageContainer.classList.add('is-dragging');
    if (previewDirection !== direction) {
      swipePreview?.remove();
      swipePreview = null;
      previewDirection = direction;
      if (target) {
        swipePreview = document.createElement('div');
        swipePreview.className = 'swipe-preview';
        swipePreview.innerHTML = stageView(stories[target.index], meta.id, target.index, stories.length);
        stageContainer.append(swipePreview);
      }
    }
    current.style.transition = 'none';
    current.style.transform = `translate3d(${distance}px,0,0)`;
    if (swipePreview) {
      swipePreview.style.transition = 'none';
      swipePreview.style.transform = `translate3d(${distance + (direction === 'next' ? width : -width)}px,0,0)`;
    }
    revealProgress();
  };
  const settleSwipeDrag = (dx: number, direction: StoryDirection | null) => {
    if (!stageContainer || swipeSettling) return;
    const target = direction ? storyNavigationTarget(selectedIndex, stories.length, direction) : null;
    const { current, incoming } = dragParts();
    if (!current) { clearSwipePreview(); return; }
    const width = current.getBoundingClientRect().width;
    const commit = Boolean(target && incoming && previewDirection === direction);
    swipeSettling = true;
    const transition = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : 'transform 220ms ease-out';
    // Force a style boundary so the release animates from the finger position.
    void current.offsetWidth;
    current.style.transition = transition;
    if (incoming) incoming.style.transition = transition;
    current.style.transform = commit ? `translate3d(${direction === 'next' ? -width : width}px,0,0)` : '';
    if (incoming) incoming.style.transform = commit ? 'translate3d(0,0,0)' :
      `translate3d(${previewDirection === 'next' ? width : -width}px,0,0)`;
    window.setTimeout(() => {
      clearSwipePreview();
      if (commit && target) activate(target.index, 'direct');
    }, transition === 'none' ? 0 : 220);
  };
  if (stageContainer) bindStorySwipe(stageContainer, direction => {
    const target = storyNavigationTarget(selectedIndex, stories.length, direction);
    if (target) activate(target.index, direction);
  }, mobile, {
    onDrag: showSwipeDrag,
    onRelease: settleSwipeDrag,
    onCancel: () => settleSwipeDrag(0, null)
  });
  stageContainer?.addEventListener('click', event => {
    const control = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-stage-previous], [data-stage-next]');
    if (!control) return;
    const direction: StoryDirection = control.hasAttribute('data-stage-previous') ? 'previous' : 'next';
    const target = storyNavigationTarget(selectedIndex, stories.length, direction);
    if (target) activate(target.index, direction, target.focus);
  });
  document.addEventListener('keydown', event => {
    if (shareDialog.open) return;
    const scrollAmount = storyStageScrollAmountForKey(event.key);
    if (scrollAmount && !mobile.matches) {
      event.preventDefault();
      stageContainer?.scrollBy({ top: scrollAmount });
      return;
    }
    const direction = storyDirectionForKey(event.key);
    if (!direction || mobile.matches || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isEditableTarget(event.target)) return;
    const target = storyNavigationTarget(selectedIndex, stories.length, direction);
    if (!target) return;
    event.preventDefault();
    activate(target.index, direction);
  });
  const trigger = app.querySelector('.day-picker-trigger') as HTMLButtonElement;
  const picker = app.querySelector('[data-calendar]') as HTMLElement;
  const closePicker = () => { picker.hidden = true; trigger.setAttribute('aria-expanded', 'false'); };
  const openPicker = () => { picker.hidden = false; trigger.setAttribute('aria-expanded', 'true'); };
  const changeMonth = (direction: StoryDirection, focusControl = false) => {
    const [year, month] = picker.dataset.month!.split('-').map(Number);
    const view = new Date(Date.UTC(year, month - 1 + (direction === 'next' ? 1 : -1), 1));
    const nextMonth = `${view.getUTCFullYear()}-${String(view.getUTCMonth() + 1).padStart(2, '0')}`;
    picker.dataset.month = nextMonth;
    picker.innerHTML = calendarMonthView(availableDates, selectedDate, nextMonth, today);
    if (focusControl) picker.querySelector<HTMLButtonElement>(`[data-calendar-month="${direction}"]`)?.focus();
  };
  bindStorySwipe(picker, direction => {
    if (!picker.hidden) changeMonth(direction);
  }, mobile);
  trigger.addEventListener('click', () => picker.hidden ? openPicker() : closePicker());
  picker.addEventListener('click', (event) => {
    const control = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!control) return;
    const selected = control.dataset.date;
    if (selected) {
      const url = new URL(location.href);
      url.search = `?date=${encodeURIComponent(selected)}`;
      location.assign(url);
      return;
    }
    const direction = control.dataset.calendarMonth as StoryDirection | undefined;
    if (!direction) return;
    changeMonth(direction, true);
  });
  document.addEventListener('click', event => { if (!picker.hidden && !event.composedPath().includes(picker) && !event.composedPath().includes(trigger)) closePicker(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !picker.hidden) { closePicker(); trigger.focus(); } });
  if (routeStory) {
    requestAnimationFrame(() => document.getElementById('article-' + routeStory.id)?.focus());
  }
  notice.addEventListener('click', () => {
    if (noticeDate !== selectedDate || missingStory) {
      location.assign('?date=' + encodeURIComponent(noticeDate));
      return;
    }
    const atStart = selectedIndex === 0;
    activate(0);
    if (atStart && stageContainer) scrollToStoryStart(stageContainer);
  });

  const showNotice = (date: string, label: string) => {
    noticeDate = date;
    notice.textContent = '↑ ' + label;
    notice.hidden = false;
  };
  const initialLatest = archive.editions[0];
  if (!fixtures) watchFeed(async () => {
    const next = (await fresh('data/archive.json')).editions;
    const latest = next[0];
    const dates = dailyDates(next);
    const nextMetas = next.filter(item => item.date === selectedDate);
    const refreshed = await refreshDay(dayMetas, nextMetas, editions, fresh);
    if (document.hidden || swipeSettling || previewDirection || shareDialog.open || !picker.hidden) return;
    const now = currentBrusselsDay();
    if (dates.join() !== availableDates.join()) {
      availableDates = dates;
      const template = document.createElement('template');
      template.innerHTML = dayNavigationView(dates, selectedDate, now);
      const steps = template.content.querySelectorAll('.day-step');
      app.querySelectorAll('.day-step').forEach((step, i) => step.replaceWith(steps[i]));
      picker.innerHTML = calendarMonthView(dates, selectedDate, picker.dataset.month!, now);
    }
    if (refreshed && stageContainer) {
      const updated = dailyStories(nextMetas, refreshed, selectedDate);
      const index = updated.findIndex(item => item.id === stories[selectedIndex]?.id);
      if (index < 0) {
        showNotice(selectedDate, 'Edition updated');
        missingStory = true;
        return;
      }
      missingStory = false;
      const { added, updated: revisions } = changesSince(acknowledged, updated);
      const rail = app.querySelector<HTMLElement>('.story-rail')!;
      const selectedRow = rail.querySelector<HTMLElement>('[aria-pressed="true"]');
      const offset = (selectedRow?.offsetTop || 0) - (rail.querySelector('.rail-stories')?.scrollTop || 0);
      const activeId = document.activeElement?.closest<HTMLElement>('.rail-story')?.dataset.storyId;
      const markup = railView(updated, meta.id, selectedDate === now, index);
      stories = updated;
      selectedIndex = index;
      dayMetas = nextMetas;
      editions = refreshed;
      rail.outerHTML = markup;
      bindRail();
      const list = app.querySelector<HTMLElement>('.rail-stories')!;
      list.scrollTop = (list.querySelector<HTMLElement>('[aria-pressed="true"]')?.offsetTop || 0) - offset;
      if (activeId) list.querySelector<HTMLElement>('[data-story-id="' + CSS.escape(activeId) + '"]')?.focus({ preventScroll: true });
      progress?.remove();
      stageContainer.parentElement!.insertAdjacentHTML('beforebegin', storyProgressView(index, stories.length));
      progress = app.querySelector<HTMLElement>('[data-story-progress]');
      updateProgress(index);
      // Keep the open article intact, even if its text was revised.
      const current = stageContainer.querySelector('.stage-story')!;
      current.classList.toggle('is-first', index === 0);
      current.classList.toggle('is-last', index === stories.length - 1);
      current.querySelector<HTMLButtonElement>('[data-stage-previous]')!.disabled = index === 0;
      current.querySelector<HTMLButtonElement>('[data-stage-next]')!.disabled = index === stories.length - 1;
      if (added.length) showNotice(selectedDate, added.length === 1 ? '1 new story' : added.length + ' new stories');
      else if (revisions.length) showNotice(selectedDate, revisions.length === 1 ? '1 updated story' : revisions.length + ' updated stories');
    }
    if (latest.date !== selectedDate && (latest.date > initialLatest.date ||
        (latest.date === initialLatest.date && latest.updatedAt > initialLatest.updatedAt))) {
      showNotice(latest.date, latest.date > initialLatest.date ? 'New edition available' : 'Latest edition updated');
    }
  });
} catch (error: any) {
  app.innerHTML = `<main class="state"><h1>News Game+</h1><p>${error.message}</p><a href="./">News archive</a></main>`;
}
