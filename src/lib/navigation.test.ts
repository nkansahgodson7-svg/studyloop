import { describe, expect, it } from 'vitest';
import { directionFor } from './navigation';

describe('directionFor', () => {
  it('pushes into a notebook and pops back out', () => {
    expect(directionFor('/', '/notebooks/1')).toBe('push');
    expect(directionFor('/notebooks/1', '/')).toBe('pop');
  });

  it('does not animate a new chat taking its real address', () => {
    expect(directionFor('/notebooks/1/chat/new', '/notebooks/1/chat/42')).toBe('none');
  });

  it('still fades between two existing chats and across notebooks', () => {
    expect(directionFor('/notebooks/1/chat/7', '/notebooks/1/chat/42')).toBe('fade');
    expect(directionFor('/notebooks/1/chat/new', '/notebooks/2/chat/42')).toBe('fade');
  });
});
