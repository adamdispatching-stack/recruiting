// One thing at a time per person: a second click waits until the first is saved, so the same XP is never spent twice.
const last = new Map();
module.exports = (key, fn) => {
  const run = (last.get(key) || Promise.resolve()).catch(() => {}).then(fn);
  last.set(key, run); const clear = () => { if (last.get(key) === run) last.delete(key); }; run.then(clear, clear);
  return run;
};
