/**
 * Run: npx tsx src/lib/resumeGuard.cases.test.ts
 * The phone's window came back from being folded and showed an empty screen (owner, 05.12.2026, twice in one hour; nothing reached the server,
 * the app counted itself as ready). The guard looks, a moment after the page comes back or starts, that the page is drawn and has something in
 * it; if not it gives the drawing a push, tells the server, and as the last resort loads the page once (not again within two minutes).
 */
import { CHECK_AFTER_MS, RELOAD_GAP_MS, STARTUP_CHECK_MS, createResumeGuard, isDrivenByProgram, type ResumeGuardDeps } from './resumeGuard.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function world(opts: { draws?: boolean; content?: boolean; visible?: boolean } = {}) {
  const w = {
    clock: 1_000_000,
    draws: opts.draws ?? true,
    content: opts.content ?? true,
    visible: opts.visible ?? true,
    timers: [] as { at: number; fn: () => void; id: number }[],
    nextId: 1,
    frames: [] as (() => void)[],
    reports: [] as { message: string; details: Record<string, unknown> }[],
    reloads: 0,
    nudges: 0,
    lastReload: 0,
    advance(ms: number) {
      const end = w.clock + ms;
      for (;;) {
        const due = w.timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        w.timers = w.timers.filter((t) => t !== due);
        w.clock = due.at;
        due.fn();
      }
      w.clock = end;
    },
  };
  const deps: ResumeGuardDeps = {
    now: () => w.clock,
    isVisible: () => w.visible,
    nextFrame: (cb) => { if (w.draws) w.frames.push(cb); },
    setTimer: (fn, ms) => { const id = w.nextId++; w.timers.push({ at: w.clock + ms, fn, id }); return id; },
    clearTimer: (id) => { w.timers = w.timers.filter((t) => t.id !== id); },
    hasContent: () => w.content,
    nudgePaint: () => { w.nudges += 1; w.draws = true; },
    report: (message, details) => { w.reports.push({ message, details }); },
    reload: () => { w.reloads += 1; },
    lastReloadAt: () => w.lastReload,
    markReload: () => { w.lastReload = w.clock; },
  };
  const flushFrames = () => { const run = w.frames; w.frames = []; run.forEach((f) => f()); };
  return { w, deps, flushFrames };
}

// a healthy page: drawn and with content, nothing happens at all
{
  const { w, deps, flushFrames } = world();
  const guard = createResumeGuard(deps);
  guard.onReturn(180_000);
  flushFrames();
  w.advance(CHECK_AFTER_MS + 5000);
  assert(w.reports.length === 0 && w.reloads === 0 && w.nudges === 0, 'a healthy page is left alone');
}

// the page is empty: a push is given and the server is told; if the push brings the content back the page is not reloaded
{
  const { w, deps, flushFrames } = world({ content: false });
  const guard = createResumeGuard(deps);
  guard.onReturn(120_000);
  flushFrames();
  w.advance(CHECK_AFTER_MS);
  assert(w.nudges === 1, 'the drawing gets a push');
  assert(w.reports.length === 1 && /blank/i.test(w.reports[0].message), `the server is told: ${JSON.stringify(w.reports)}`);
  assert(w.reports[0].details.hasContent === false && w.reports[0].details.hiddenMs === 120_000 && w.reports[0].details.phase === 'return', 'what was seen goes with it');
  w.content = true;
  flushFrames();
  w.advance(10_000);
  assert(w.reloads === 0, 'the page that came back to life is not reloaded');
  assert(w.reports.some((r) => /recovered/i.test(r.message)), 'the recovery is told as well');
}

// still empty after the push: one reload, and not a second one within two minutes
{
  const { w, deps, flushFrames } = world({ content: false });
  const guard = createResumeGuard(deps);
  const reloads = () => w.reloads;
  guard.onReturn(90_000);
  flushFrames();
  w.advance(CHECK_AFTER_MS + 10_000);
  assert(reloads() === 1, `one reload when the page stays empty (${reloads()})`);
  guard.onReturn(90_000);
  flushFrames();
  w.advance(CHECK_AFTER_MS + 10_000);
  assert(reloads() === 1, 'no second reload within the gap');
  w.advance(RELOAD_GAP_MS);
  guard.onReturn(90_000);
  flushFrames();
  w.advance(CHECK_AFTER_MS + 10_000);
  assert(reloads() === 2, 'a reload is allowed again after the gap');
}

// the page never gets a frame (the window is not drawing at all): the same road, with the push first
{
  const { w, deps, flushFrames } = world({ draws: false });
  const guard = createResumeGuard(deps);
  guard.onReturn(60_000);
  flushFrames();
  w.advance(CHECK_AFTER_MS);
  assert(w.nudges === 1 && w.reports[0].details.painted === false, 'a window that does not draw is noticed');
  flushFrames();
  w.advance(10_000);
  assert(w.reloads === 0, 'drawing came back after the push: no reload');
}

// the person folded the app again before the look: nothing is done for a page nobody sees
{
  const { w, deps, flushFrames } = world({ content: false });
  const guard = createResumeGuard(deps);
  guard.onReturn(60_000);
  w.visible = false;
  flushFrames();
  w.advance(CHECK_AFTER_MS + 10_000);
  assert(w.reports.length === 0 && w.reloads === 0, 'a page that is hidden is not judged');
}

// the start of the page: the same look once the first seconds have passed
{
  const { w, deps, flushFrames } = world({ content: false });
  const guard = createResumeGuard(deps);
  guard.onStart();
  flushFrames();
  w.advance(STARTUP_CHECK_MS);
  assert(w.reports.length === 1 && w.reports[0].details.phase === 'start', 'a page that starts empty is told about');
  flushFrames();
  w.advance(10_000);
  assert(w.reloads === 1, 'and loaded once more');
}
{
  const { w, deps, flushFrames } = world();
  const guard = createResumeGuard(deps);
  guard.onStart();
  flushFrames();
  w.advance(STARTUP_CHECK_MS + 10_000);
  assert(w.reports.length === 0 && w.reloads === 0, 'a page that starts well is left alone');
}

{
  assert(isDrivenByProgram({ webdriver: true }), 'a window that a program drives says so, and is not watched for a blank screen');
  assert(!isDrivenByProgram({ webdriver: false }), 'the window of a person is watched');
  assert(!isDrivenByProgram({}) && !isDrivenByProgram(undefined), 'a browser that says nothing is the window of a person');
}

console.log('All resumeGuard cases passed.');
