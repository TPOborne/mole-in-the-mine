import { useEffect } from 'react';

/** Keep the screen on while a game is being played, where the browser allows it. */
export function useAwake(on: boolean) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null, over = false;
    // The browser lets go whenever the page is hidden, so ask again on the way back.
    const ask = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const got = await navigator.wakeLock.request('screen');
        if (over) void got.release();
        else lock = got;
      } catch { /* Low battery, or not allowed. The game works without it. */ }
    };
    void ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release();
    };
  }, [on]);
}

let known: boolean | null = null;
/** Whether 3D is available. The test canvas is given back, as iPhones allow only a few at once. */
export function has3D(): boolean {
  if (known === null) {
    const gl = document.createElement('canvas').getContext('webgl2');
    known = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return known;
}
