export function createRingLogger(limit = 300) {
  const entries = [];
  let nextId = 1;
  return {
    add(level, message, details = {}) {
      const entry = { id: nextId++, time: new Date().toISOString(), level, message: String(message).slice(0, 500), ...details };
      entries.push(entry);
      if (entries.length > limit) entries.splice(0, entries.length - limit);
      return entry;
    },
    list(since = 0) { const cursor = Number.isFinite(Number(since)) ? Number(since) : 0; return entries.filter(entry => entry.id > cursor).slice(-limit); },
    clear() { entries.length = 0; },
    get size() { return entries.length; }
  };
}
