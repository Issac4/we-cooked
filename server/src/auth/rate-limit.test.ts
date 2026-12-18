import { describe, expect, it } from 'vitest';
import { FailureLimiter } from './rate-limit.js';

describe('FailureLimiter', () => {
  it('blocks after the limit and forgets after the window', () => {
    let now = 0;
    const limiter = new FailureLimiter(2, 1000, { now: () => now });
    limiter.fail('a');
    expect(limiter.isBlocked('a')).toBe(false);
    limiter.fail('a');
    expect(limiter.isBlocked('a')).toBe(true);
    now = 1001;
    expect(limiter.isBlocked('a')).toBe(false);
  });

  it('drops old keys nobody asks about again', () => {
    let now = 0;
    const limiter = new FailureLimiter(5, 1000, { now: () => now });
    for (let i = 0; i < 50; i++) limiter.fail(`ip-${i}`);
    expect(limiter.size).toBe(50);
    now = 2000;
    limiter.fail('new');
    expect(limiter.size).toBe(1);
  });

  it('never holds more than maxKeys, dropping the one that failed longest ago', () => {
    const limiter = new FailureLimiter(1, 1000, { now: () => 0, maxKeys: 3 });
    for (const key of ['a', 'b', 'c']) limiter.fail(key);
    limiter.fail('a'); // now the most recent
    limiter.fail('d');
    expect(limiter.size).toBe(3);
    expect(['a', 'b', 'c', 'd'].filter((k) => limiter.isBlocked(k))).toEqual(['a', 'c', 'd']);
  });

  it('keeps a blocked key while there are others to drop', () => {
    const limiter = new FailureLimiter(2, 1000, { now: () => 0, maxKeys: 3 });
    limiter.fail('victim');
    limiter.fail('victim');
    for (let i = 0; i < 20; i++) limiter.fail(`noise-${i}`);
    expect(limiter.isBlocked('victim')).toBe(true);
    expect(limiter.size).toBe(3);
  });

  it('forgives only the latest failure', () => {
    const limiter = new FailureLimiter(2, 1000, { now: () => 0 });
    limiter.fail('a');
    limiter.fail('a');
    limiter.forgive('a');
    expect(limiter.isBlocked('a')).toBe(false);
    limiter.fail('a');
    expect(limiter.isBlocked('a')).toBe(true);
    limiter.forgive('unknown');
    expect(limiter.size).toBe(1);
  });
});
