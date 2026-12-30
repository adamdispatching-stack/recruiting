// A background job that never runs on top of itself: while one run is still working (a slow AI answer), the next tick is
// skipped, so the same messages are not read, paid for or answered twice. A run stuck for half an hour no longer blocks.
module.exports = (fn, staleMs = 30 * 60000) => {
  let since = 0;
  return async (...args) => {
    if (since && Date.now() - since < staleMs) return undefined;
    const mine = Date.now(); since = mine;
    try { return await fn(...args); } finally { if (since === mine) since = 0; }
  };
};
