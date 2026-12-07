import { describe, expect, it } from 'vitest';
import { OPENUI_PROMPT as library } from './openui-library';
import { OPENUI_PROMPT as copy } from './openui-prompt';

describe('openui prompt', () => {
  it('matches the library', () => {
    expect(copy).toBe(library);
  });
});
