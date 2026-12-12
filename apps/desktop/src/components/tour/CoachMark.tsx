// SPDX-FileCopyrightText: 2026 The Notebarn contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { focusRect, placeCard, type Rect } from '@notebarn/guide-content';
import * as React from 'react';

/** Looks for the control a step describes, by the name the app gave it in `data-tour`. */
export function findTourTarget(...names: (string | null | undefined)[]): HTMLElement | null {
  for (const name of names) {
    if (!name) continue;
    for (const element of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
      const box = element.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) return element;
    }
  }
  return null;
}

const toRect = (box: DOMRect): Rect => ({
  x: box.left,
  y: box.top,
  width: box.width,
  height: box.height,
});

interface CoachLayout {
  /** The ring around the control, or null when the control is not on screen. */
  ring: Rect | null;
  card: { x: number; y: number };
}

/**
 * Keeps a card next to a control without ever covering it, following scrolling, resizing and
 * the control appearing late. Nothing is dimmed and nothing is blocked: the ring is only drawn.
 */
export function useCoachLayout(
  /** Names to look for, in order, joined with `|`; empty when there is nothing to point at. */
  targetKey: string,
  cardRef: React.RefObject<HTMLElement | null>,
): CoachLayout {
  const [layout, setLayout] = React.useState<CoachLayout>({ ring: null, card: { x: 12, y: 12 } });

  React.useLayoutEffect(() => {
    const targetNames = targetKey ? targetKey.split('|') : [];
    let frame = 0;
    const measure = () => {
      frame = 0;
      const card = cardRef.current;
      if (!card) return;
      const size = { width: card.offsetWidth, height: card.offsetHeight };
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const element = findTourTarget(...targetNames);
      const whole = element ? toRect(element.getBoundingClientRect()) : null;
      const target = whole ? focusRect(whole) : null;
      // Settings opens beside the card, which docks to the window's right edge (see index.css).
      const spot = element?.closest('[data-tour-nonmodal]')
        ? { x: Math.max(12, viewport.width - size.width - 12), y: 12 }
        : placeCard(
            target ?? { x: viewport.width, y: viewport.height, width: 0, height: 0 },
            size,
            viewport,
            { region: whole ?? undefined },
          );
      setLayout((previous) => {
        const same =
          previous.card.x === spot.x &&
          previous.card.y === spot.y &&
          previous.ring?.x === target?.x &&
          previous.ring?.y === target?.y &&
          previous.ring?.width === target?.width &&
          previous.ring?.height === target?.height &&
          (previous.ring === null) === (target === null);
        return same ? previous : { ring: target, card: { x: spot.x, y: spot.y } };
      });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    const observer = new ResizeObserver(schedule);
    observer.observe(document.body);
    if (cardRef.current) observer.observe(cardRef.current);
    // A control that is not there yet (a page still opening) is found when it arrives.
    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      observer.disconnect();
      mutations.disconnect();
    };
  }, [targetKey, cardRef]);

  return layout;
}

/** The ring that marks the control. It cannot be clicked, so the control underneath still works. */
export function Spotlight({ rect }: { rect: Rect | null }) {
  if (!rect) return null;
  return (
    <div
      aria-hidden="true"
      data-testid="tour-spotlight"
      className="tour-spotlight pointer-events-none fixed z-[60] rounded-md"
      style={{
        left: rect.x - 5,
        top: rect.y - 5,
        width: rect.width + 10,
        height: rect.height + 10,
      }}
    />
  );
}
