/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Vitest may stub CSS imports (`?raw`) as empty strings. Read the physical
// stylesheet to verify these avatar-layout rules independently of CSS loading.
const css = readFileSync(new URL('./GroupBillsOverview.css', import.meta.url), 'utf8');
const component = readFileSync(new URL('./GroupBillsOverview.tsx', import.meta.url), 'utf8');

describe('P10.2L group overview avatar clipping regression', () => {
  it('keeps the first avatar inside its flex box', () => {
    expect(css).toMatch(/\.group-bills-neo\s+\.group-bills-overview__avatars\s*>\s*:first-child\s*\{\s*margin-left:\s*0(?:px)?\s*;/);
    expect(css).toMatch(/\bflex:\s*0\s+0\s+28px\s*;/);
    expect(css).toMatch(/\bobject-fit:\s*cover\s*;/);
  });
});

describe('group-members Pip target contract', () => {
  it('marks the mobile manage-members button rendered by GroupBillsOverview', () => {
    expect(component).toMatch(/className="group-bills-overview__manage"\s+data-pip-guide="group-members"/);
  });

  it('keeps the desktop members-card manage button marked', () => {
    expect(component).toMatch(/className="group-bills-members-card__manage"\s+data-pip-guide="group-members"/);
  });
});
