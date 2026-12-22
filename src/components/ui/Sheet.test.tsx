import React, { useEffect, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { SheetFrame, SheetProvider, useSheet } from './Sheet';

function DelayedSheet() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 15);
    return () => clearTimeout(timer);
  }, []);
  if (!ready) return null;
  return (
    <SheetFrame
      title="Notebook actions"
      body={
        <button type="button" className="setting-row">
          Add a source
        </button>
      }
    />
  );
}

function Harness() {
  const { open } = useSheet();
  return (
    <button type="button" onClick={() => open(<DelayedSheet />)}>
      Notebook options
    </button>
  );
}

describe('Sheet focus', () => {
  it('moves focus into a lazily loaded sheet once its panel mounts', async () => {
    const { container } = render(
      <SheetProvider>
        <Harness />
      </SheetProvider>
    );
    const trigger = container.querySelector('button') as HTMLButtonElement;
    trigger.focus();
    fireEvent.click(trigger);
    expect(document.activeElement).toBe(trigger);

    await waitFor(() => {
      const panel = document.querySelector('.sheet-panel');
      expect(panel).not.toBeNull();
      expect(panel?.contains(document.activeElement)).toBe(true);
    });
    expect(document.activeElement).not.toBe(trigger);
  });
});
