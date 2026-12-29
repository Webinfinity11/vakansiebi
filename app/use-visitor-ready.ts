'use client';
import { useSyncExternalStore } from 'react';

/* Third-party counters cost several hundred milliseconds of main-thread time
   on a phone, and they used to arrive while the page was still hydrating — the
   moment a reader first taps. They now wait for the reader's first gesture, or
   for a quiet moment a few seconds after the page has loaded, whichever comes
   first. Nothing is dropped: each counter queues its calls until its tag runs. */
const quietDelay = 4000;
const gestures = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'];
let ready = false;
let started = false;
const listeners = new Set<() => void>();

function finish() {
  if (ready) return;
  ready = true;
  for (const name of gestures)
    window.removeEventListener(name, finish, { capture: true });
  for (const listener of listeners) listener();
}

function start() {
  if (started) return;
  started = true;
  for (const name of gestures)
    window.addEventListener(name, finish, { capture: true, passive: true });
  const wait = () => window.setTimeout(finish, quietDelay);
  if (document.readyState === 'complete') wait();
  else window.addEventListener('load', wait, { once: true });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  start();
  return () => listeners.delete(listener);
}

/** True once the reader has acted, or the loaded page has been quiet for a while. */
export function useVisitorReady() {
  return useSyncExternalStore(
    subscribe,
    () => ready,
    () => false,
  );
}
