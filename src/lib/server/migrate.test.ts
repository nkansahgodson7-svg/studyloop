// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { shouldMigrate } from './migrate';

describe('shouldMigrate', () => {
  it('migrates outside Vercel and on production builds', () => {
    expect(shouldMigrate({})).toBe(true);
    expect(shouldMigrate({ VERCEL_ENV: 'production' })).toBe(true);
  });

  it('skips preview and development builds unless opted in', () => {
    expect(shouldMigrate({ VERCEL_ENV: 'preview' })).toBe(false);
    expect(shouldMigrate({ VERCEL_ENV: 'development' })).toBe(false);
    expect(
      shouldMigrate({ VERCEL_ENV: 'preview', MIGRATE_ON_PREVIEW: '1' })
    ).toBe(true);
  });
});
