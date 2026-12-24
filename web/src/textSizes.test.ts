import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const SRC = import.meta.dirname;
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));

/** Tailwind's own sizes are switched off in index.css, so using one would quietly do nothing. */
const ONE_OFF = /(?<![\w-])(?:text-(?:\[(?:length:)?[\d.]+(?:px|r?em)\]|(?:xs|sm|base|lg|\d?xl)(?![\w-])|(?:title|heading|subheading|recipe|step|step-number|body|secondary|label)\/)|leading-[\w[])/g;

test('text sizes come from the named scale in index.css', () => {
  const found = files.flatMap((f) => (readFileSync(join(SRC, f), 'utf8').match(ONE_OFF) ?? []).map((cls) => `${f}: ${cls}`));
  expect(found).toEqual([]);
});

test('the check above recognises the old sizes', () => {
  expect('text-[13px] md:text-sm text-2xl leading-9 leading-[17px] text-[length:13px] text-body/[18px]'.match(ONE_OFF)).toHaveLength(7);
  expect('text-secondary text-label text-[#922B21] text-step-number text-muted/60'.match(ONE_OFF)).toBeNull();
});
