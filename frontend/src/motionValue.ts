// Only the moving indicator subscribes. Release decisions still use raw
// finger travel synchronously, even when a gesture ends before the next paint.
export function createMotionValue() {
  let value = 0;
  let frame: number | null = null;
  const listeners = new Set<() => void>();
  function notify() {
    frame = null;
    for (const listener of listeners) listener();
  }
  return {
    read: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size && frame !== null) {
          cancelAnimationFrame(frame);
          frame = null;
        }
      };
    },
    set(next: number) {
      if (Object.is(next, value)) return;
      value = next;
      if (listeners.size && frame === null) frame = requestAnimationFrame(notify);
    },
  };
}
export type MotionValue = ReturnType<typeof createMotionValue>;
