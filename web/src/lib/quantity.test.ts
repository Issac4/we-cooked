import { describe, expect, it } from 'vitest';
import { formatQuantity, parseQuantity } from '@wecooked/shared';

// The recipe form reads the quantity box with parseQuantity.
describe('parseQuantity', () => {
  it.each([
    ['2', 2],
    ['1.5', 1.5],
    ['1,5', 1.5],
    ['1/2', 0.5],
    ['1 1/2', 1.5],
    ['½', 0.5],
    ['1½', 1.5],
    ['  3 ', 3],
    ['0', 0],
  ])('reads %j as %d', (input, value) => {
    expect(parseQuantity(input)).toBeCloseTo(value);
  });

  it.each(['', '   ', 'a pinch', '-1', '1/0', '9'.repeat(400), '1 / 2 / 3'])('gives up on %j', (input) => {
    expect(parseQuantity(input)).toBeNull();
  });

  it('writes back what it reads', () => {
    for (const s of ['½', '1½', '2⅓', '2.4', '3']) expect(formatQuantity(parseQuantity(s))).toBe(s);
  });
});
