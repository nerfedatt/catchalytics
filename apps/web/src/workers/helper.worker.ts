// One helper thread of the sim pool (composables/pool.ts): runs one job at a time.
import type { GameData } from '@pokecatch/core';
import { jobRunner, type HelperJob } from './jobs.ts';

let run: ReturnType<typeof jobRunner> | null = null;

self.onmessage = (e: MessageEvent<{ init?: GameData; job?: HelperJob }>) => {
  if (e.data.init) {
    run = jobRunner(e.data.init);
    return;
  }
  try {
    self.postMessage({ res: run!(e.data.job!) });
  } catch (err) {
    self.postMessage({ error: (err as Error).message });
  }
};
