import { useEffect, useRef } from 'react';

/** Small chat animations. They use the browser's animation API (no CSS to add) and are off for "reduce motion". */
export const motionOk = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Plays a quick "pop" on the element whenever `value` changes after the first render (e.g. a reaction count). */
export function usePop<T extends HTMLElement>(value: unknown, grow = 1.22) {
  const ref = useRef<T>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!motionOk()) return;
    ref.current?.animate?.(
      [{ transform: 'scale(1)' }, { transform: `scale(${grow})` }, { transform: 'scale(1)' }],
      { duration: 260, easing: 'cubic-bezier(.34,1.56,.64,1)' },
    );
  }, [value, grow]);
  return ref;
}

/** Plays an entrance animation once, when the element first appears, if `play` is true. */
export function useEnter<T extends HTMLElement>(play: boolean, keyframes: Keyframe[], duration = 220) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!play || !motionOk()) return;
    ref.current?.animate?.(keyframes, { duration, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }, []); // Only when the element first appears.
  return ref;
}

export const POP_IN: Keyframe[] = [
  { opacity: 0, transform: 'scale(.5)' },
  { opacity: 1, transform: 'scale(1.12)', offset: 0.7 },
  { opacity: 1, transform: 'scale(1)' },
];

export const RISE_IN: Keyframe[] = [
  { opacity: 0, transform: 'translateY(8px)' },
  { opacity: 1, transform: 'translateY(0)' },
];
