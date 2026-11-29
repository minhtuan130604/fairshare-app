/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Vitest may stub CSS imports (`?raw`) as empty strings. Read the physical
// stylesheet to verify these avatar-layout rules independently of CSS loading.
const css = readFileSync(new URL('./GroupBillsOverview.css', import.meta.url), 'utf8');

describe('P10.2L group overview avatar clipping regression', () => {
  it('keeps the first avatar inside its flex box', () => {
    expect(css).toMatch(/\.group-bills-neo\s+\.group-bills-overview__avatars\s*>\s*:first-child\s*\{\s*margin-left:\s*0(?:px)?\s*;/);
    expect(css).toMatch(/\bflex:\s*0\s+0\s+28px\s*;/);
    expect(css).toMatch(/\bobject-fit:\s*cover\s*;/);
  });
});
