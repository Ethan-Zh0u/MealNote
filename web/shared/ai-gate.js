export function createAiGate(max = 2) {
  const active = new Map();
  return {
    acquire(key) {
      const count = active.get(key) ?? 0;
      if (count >= max) return null;
      active.set(key, count + 1);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const next = (active.get(key) ?? 1) - 1;
        if (next > 0) active.set(key, next);
        else active.delete(key);
      };
    },
  };
}
