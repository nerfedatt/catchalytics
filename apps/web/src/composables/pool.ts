// A pool of helper threads for the heavy sims (workers/helper.worker.ts). Threads start only when work is queued, one
// job each at a time, and stop after a minute with nothing to do, so an idle page holds no extra memory.
import { toRaw } from 'vue';
import type { GameData } from '@pokecatch/core';
import type { HelperJob, HelperJobResult } from '../workers/jobs.ts';
// Inlined in the page's own script: a tab left open across a deploy can't fetch the old worker file any more.
import HelperWorker from '../workers/helper.worker.ts?worker&inline';

/**
 * Most helper threads: every core but two, so the page and the rest of the computer keep some (a page can't lower its
 * threads' priority), at most 16, and 4 on devices with 4 GB of memory or less.
 */
export const POOL_SIZE = (() => {
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  return Math.max(1, Math.min(cores - 2, memory <= 4 ? 4 : 16));
})();
const IDLE_MS = 60_000;

interface Task {
  d: GameData;
  job: HelperJob;
  ok: (r: unknown) => void;
  ko: (e: Error) => void;
}
interface Helper {
  w: Worker;
  data: GameData | null;
  task: Task | null;
}

const helpers: Helper[] = [];
const queue: Task[] = [];
let idle: ReturnType<typeof setTimeout> | undefined;

function spawn(): Helper {
  const h: Helper = {
    w: new HelperWorker(),
    data: null,
    task: null,
  };
  h.w.onmessage = (e: MessageEvent<{ res?: unknown; error?: string }>) => {
    const t = h.task;
    h.task = null;
    if (e.data.error != null) t?.ko(new Error(e.data.error));
    else t?.ok(e.data.res);
    pump();
  };
  h.w.onerror = (e) => {
    e.preventDefault();
    h.task?.ko(new Error(e.message || 'Sim thread failed'));
    h.w.terminate();
    helpers.splice(helpers.indexOf(h), 1);
    pump();
  };
  helpers.push(h);
  return h;
}

function pump() {
  clearTimeout(idle);
  while (queue.length) {
    const h = helpers.find((x) => !x.task) ?? (helpers.length < POOL_SIZE ? spawn() : null);
    if (!h) return;
    const t = queue.shift()!;
    h.task = t;
    if (h.data !== t.d) {
      h.w.postMessage({ init: t.d });
      h.data = t.d;
    }
    h.w.postMessage({ job: t.job });
  }
  if (helpers.every((h) => !h.task))
    idle = setTimeout(() => {
      for (const h of helpers.splice(0)) h.w.terminate();
    }, IDLE_MS);
}

/** Runs jobs on the helper threads, in order of arrival; results in the jobs' order. */
export function runJobs<J extends HelperJob>(data: GameData, jobs: J[]): Promise<HelperJobResult[J['kind']][]> {
  const d = toRaw(data);
  const done = jobs.map(
    (job) =>
      new Promise<HelperJobResult[J['kind']]>((ok, ko) => {
        // A plain copy: Vue proxies can't be sent to a thread.
        queue.push({ d, job: JSON.parse(JSON.stringify(job)) as J, ok: ok as (r: unknown) => void, ko });
      }),
  );
  pump();
  return Promise.all(done);
}
