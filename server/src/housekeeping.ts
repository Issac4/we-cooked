import { logError } from './log.js';

export interface Chore {
  name: string;
  run: () => unknown;
}

/** Runs each chore in turn. One that fails is logged and does not stop the others. */
export async function runChores(chores: Chore[]): Promise<void> {
  for (const chore of chores) {
    try {
      await chore.run();
    } catch (err) {
      logError('housekeeping_failed', err, { chore: chore.name });
    }
  }
}
