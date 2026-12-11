// Long-poll wakeups and fixed-window rate limits, both in memory. One relay
// process serves everything; running several would need these in Redis or
// Postgres LISTEN/NOTIFY instead.

export function createWaiters() {
  const map = new Map();
  return {
    // Resolves with "notify", "timeout" or "abort", whichever comes first.
    wait(keys, ms, signal) {
      return new Promise((resolve) => {
        if (signal?.aborted || ms <= 0) return resolve(signal?.aborted ? "abort" : "timeout");
        const entry = {};
        let timer;
        const onAbort = () => entry.done("abort");
        entry.done = (why) => {
          clearTimeout(timer);
          signal?.removeEventListener("abort", onAbort);
          for (const k of keys) {
            const set = map.get(k);
            if (!set) continue;
            set.delete(entry);
            if (!set.size) map.delete(k);
          }
          resolve(why);
        };
        for (const k of keys) {
          if (!map.has(k)) map.set(k, new Set());
          map.get(k).add(entry);
        }
        timer = setTimeout(() => entry.done("timeout"), ms);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    },
    notify(...keys) {
      for (const k of keys) {
        const set = map.get(k);
        if (!set) continue;
        for (const e of [...set]) e.done("notify");
      }
    },
    count: () => [...map.values()].reduce((n, s) => n + s.size, 0),
  };
}

export function createLimiter(now = Date.now) {
  const hits = new Map();
  let lastSweep = now();
  return {
    // null when allowed, otherwise the seconds until the window resets.
    take(key, limit, windowMs) {
      const t = now();
      if (t - lastSweep > 60000) {
        for (const [k, h] of hits) if (h.reset <= t) hits.delete(k);
        lastSweep = t;
      }
      let h = hits.get(key);
      if (!h || h.reset <= t) hits.set(key, (h = { count: 0, reset: t + windowMs }));
      h.count++;
      return h.count <= limit ? null : Math.max(1, Math.ceil((h.reset - t) / 1000));
    },
  };
}
