import { describe, expect, it, vi } from 'vitest';
import { onceShutdown, singleFlight } from './lifecycle.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('singleFlight', () => {
  it('never runs the task twice at the same time', async () => {
    const gate = deferred();
    const task = vi.fn(() => gate.promise);
    const job = singleFlight(task);
    const a = job.run();
    const b = job.run();
    expect(task).toHaveBeenCalledTimes(1);
    gate.resolve();
    await Promise.all([a, b]);
    await job.run();
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('says when the current run is over', async () => {
    const gate = deferred();
    const job = singleFlight(() => gate.promise);
    await job.idle(); // nothing running
    void job.run();
    let done = false;
    void job.idle().then(() => (done = true));
    await tick();
    expect(done).toBe(false);
    gate.resolve();
    await tick();
    expect(done).toBe(true);
  });
});

describe('onceShutdown', () => {
  function setup() {
    const housekeeping = deferred();
    const steps = {
      closeServer: vi.fn(async () => {}),
      idle: vi.fn(() => housekeeping.promise),
      closeDb: vi.fn(),
      exit: vi.fn(),
      log: vi.fn(),
    };
    return { steps, housekeeping, shutdown: onceShutdown(steps) };
  }

  it('waits for housekeeping before closing the database', async () => {
    const { steps, housekeeping, shutdown } = setup();
    shutdown('SIGTERM');
    await tick();
    expect(steps.closeServer).toHaveBeenCalledTimes(1);
    expect(steps.closeDb).not.toHaveBeenCalled();
    housekeeping.resolve();
    await tick();
    expect(steps.closeDb).toHaveBeenCalledTimes(1);
    expect(steps.exit).toHaveBeenCalledWith(0);
  });

  it('shuts down once when several signals arrive', async () => {
    const { steps, housekeeping, shutdown } = setup();
    shutdown('SIGTERM');
    shutdown('SIGINT');
    shutdown('SIGTERM');
    housekeeping.resolve();
    await tick();
    expect(steps.closeServer).toHaveBeenCalledTimes(1);
    expect(steps.closeDb).toHaveBeenCalledTimes(1);
    expect(steps.exit).toHaveBeenCalledTimes(1);
    expect(steps.log).toHaveBeenCalledTimes(1);
  });

  it('exits with an error if a step fails', async () => {
    const { steps, shutdown } = setup();
    steps.closeServer.mockRejectedValueOnce(new Error('stuck'));
    shutdown('SIGTERM');
    await tick();
    expect(steps.closeDb).not.toHaveBeenCalled();
    expect(steps.exit).toHaveBeenCalledWith(1);
  });
});
