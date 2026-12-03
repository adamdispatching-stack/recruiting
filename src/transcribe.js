// Speech to text for the dispatchers' recordings. Claude cannot take audio, so this one step goes to OpenAI
// (OPENAI_API_KEY); Claude then writes the summary from the text. Without the key nothing is sent anywhere.
// TRANSCRIBE_MODEL: default whisper-1, which also says which language was spoken.
const on = () => !!process.env.OPENAI_API_KEY;
const EXT = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// what went wrong, in plain words
function explain(status, code, message) {
  if (status === 0) return { retry: true, why: 'Could not reach OpenAI (network or timeout).' };
  if (status === 401) return { why: 'The OpenAI key is wrong or was deleted. Put a working key in OPENAI_API_KEY on Railway (Variables).' };
  if (code === 'insufficient_quota' || /quota|billing/i.test(message)) return { why: 'The OpenAI account has no credit. Add credit at platform.openai.com, Billing.' };
  if (status === 429 || status >= 500) return { retry: true, why: 'OpenAI was busy.' };
  if (status === 413) return { why: 'The recording is too big for OpenAI (25 MB at most).' };
  return { why: 'OpenAI could not read this recording: ' + String(message || '').slice(0, 160) };
}

// buf: the audio file. Returns { text, language, seconds }; language is a name in lower case ("english") or null.
// Throws an Error whose message says what to fix.
async function run(buf, mime, { timeout = 240000 } = {}) {
  if (!on()) throw new Error('No OpenAI key is set');
  const model = process.env.TRANSCRIBE_MODEL || 'whisper-1'; const detail = model === 'whisper-1';
  let last = null;
  for (let i = 0; i < 3; i++) {
    if (i) await sleep(2000 * i);
    const form = new FormData();
    form.append('file', new Blob([buf], { type: mime }), 'note.' + (EXT[mime] || 'webm'));
    form.append('model', model);
    form.append('response_format', detail ? 'verbose_json' : 'json');
    form.append('prompt', 'A truck dispatcher talks about the working day: drivers, loads, brokers, trailers, pickups and deliveries.');
    let status = 0, j = null;
    try {
      const r = await fetch((process.env.TRANSCRIBE_URL || 'https://api.openai.com/v1') + '/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.OPENAI_API_KEY }, body: form, signal: AbortSignal.timeout(timeout) });
      status = r.status; j = await r.json().catch(() => null);
      if (r.ok && j && typeof j.text === 'string') return { text: j.text.trim(), language: j.language ? String(j.language).toLowerCase() : null, seconds: Math.round(+j.duration || 0) };
    } catch (e) { status = 0; j = { error: { message: e.message } }; }
    const err = (j && j.error) || {}; last = explain(status, err.code, String(err.message || ''));
    if (!last.retry) break;
  }
  throw new Error(last ? last.why : 'OpenAI gave no answer');
}

const model = () => process.env.TRANSCRIBE_MODEL || 'whisper-1';
module.exports = { on, run, model };
