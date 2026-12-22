import React, { useEffect, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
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

afterEach(cleanup);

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

  it('restores focus only after a dragged sheet has its closed classes', async () => {
    const { container } = render(
      <SheetProvider>
        <Harness />
      </SheetProvider>
    );
    const trigger = container.querySelector('button') as HTMLButtonElement;
    const root = container.querySelector('.sheet-root') as HTMLElement;
    trigger.focus();
    fireEvent.click(trigger);
    await waitFor(() => expect(root.querySelector('.sheet-panel')?.contains(document.activeElement)).toBe(true));

    const grab = root.querySelector('.sheet__grab') as HTMLElement;
    const at = (clientY: number) => {
      const touch = { identifier: 1, clientX: 100, clientY, target: grab };
      return { touches: [touch], changedTouches: [touch] };
    };
    fireEvent.touchStart(grab, at(100));
    fireEvent.touchMove(grab, at(400));
    expect(root.className).toContain('is-dragging');
    expect(root.style.getPropertyValue('--sheet-drag')).toBe('300px');

    let classesAtFocus: string | null = null;
    trigger.addEventListener('focus', () => (classesAtFocus = root.className));
    fireEvent.touchEnd(grab, at(400));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(classesAtFocus).not.toMatch(/is-open|is-dragging/);
    expect(root.style.getPropertyValue('--sheet-drag')).toBe('');
  });

  it('goes back to the parent sheet, then closes and returns focus to the opener', async () => {
    function Child() {
      return <SheetFrame title="Password" body={<input aria-label="New password" />} />;
    }
    function Parent() {
      const { open } = useSheet();
      return (
        <SheetFrame
          title="Settings"
          body={
            <button type="button" onClick={() => open(<Child />)}>
              Password
            </button>
          }
        />
      );
    }
    function Opener() {
      const { open } = useSheet();
      return (
        <button type="button" onClick={() => open(<Parent />)}>
          Open settings
        </button>
      );
    }
    const { getByText, getByLabelText, queryByLabelText, container } = render(
      <SheetProvider>
        <Opener />
      </SheetProvider>
    );
    const trigger = getByText('Open settings');
    const title = () => container.querySelector('.sheet__title')?.textContent;
    trigger.focus();
    fireEvent.click(trigger);
    await waitFor(() => expect(container.querySelector('.sheet-root')?.className).toContain('is-open'));
    expect(queryByLabelText('Back')).toBeNull();

    fireEvent.click(getByText('Password'));
    expect(title()).toBe('Password');
    await waitFor(() => expect(document.activeElement).toBe(getByLabelText('New password')));

    fireEvent.click(getByLabelText('Back'));
    expect(title()).toBe('Settings');
    expect(queryByLabelText('Back')).toBeNull();

    fireEvent.click(getByLabelText('Close'));
    expect(document.activeElement).toBe(trigger);
    await waitFor(() => expect(container.querySelector('.sheet-panel')).toBeNull());
  });
});
