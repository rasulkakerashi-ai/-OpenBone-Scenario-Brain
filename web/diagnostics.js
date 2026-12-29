export function createRingLogger(limit = 300) {
  const entries = [];
  return {
    add(level, message, details = {}) {
      const entry = { id: entries.length ? entries[entries.length - 1].id + 1 : 1, time: new Date().toISOString(), level, message: String(message).slice(0, 500), ...details };
      entries.push(entry);
      if (entries.length > limit) entries.splice(0, entries.length - limit);
      return entry;
    },
    list(since = 0) { return entries.filter(entry => entry.id > since).slice(-limit); },
    clear() { entries.length = 0; },
    get size() { return entries.length; }
  };
}
