// Nghe Hoa – proxy dịch (Cloudflare Worker). Key được giữ bí mật trên Cloudflare, không nằm trong GitHub.
// Biến (Settings → Variables and Secrets): GEMINI_KEY (miễn phí) và/hoặc DEEPSEEK_KEY. Tùy chọn: GEMINI_MODEL, DEEPSEEK_MODEL.
const ALLOWED = 'https://m7g8d7scm7-afk.github.io'; // chỉ web của bạn được gọi

export default {
  async fetch(req, env) {
    const o = req.headers.get('Origin') || '';
    const cors = { 'Access-Control-Allow-Origin': o === ALLOWED ? o : ALLOWED, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST,OPTIONS', 'Vary': 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'POST') return new Response('Nghe Hoa proxy OK', { headers: cors });
    if (o && o !== ALLOWED) return new Response('Forbidden', { status: 403, headers: cors });
    let b;
    try { b = await req.json(); } catch (e) { return new Response('Bad JSON', { status: 400, headers: cors }); }
    const { messages = [], json = true, max = 1500 } = b;
    const order = [];
    if (env.GEMINI_KEY) order.push(gemini);
    if (env.DEEPSEEK_KEY) order.push(deepseek);
    if (!order.length) return new Response('Chưa cài GEMINI_KEY hoặc DEEPSEEK_KEY', { status: 500, headers: cors });
    let err = null;
    for (const fn of order) {
      try {
        const text = await fn(env, messages, json, max);
        return new Response(JSON.stringify({ text }), { headers: { ...cors, 'Content-Type': 'application/json' } });
      } catch (e) { err = e; }
    }
    return new Response(String(err && err.message || err), { status: (err && err.status) || 502, headers: cors });
  }
};

async function gemini(env, messages, json, max) {
  const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
  const body = {
    contents: [{ role: 'user', parts: [{ text: messages.filter(m => m.role !== 'system').map(m => m.content).join('\n') }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: Math.max(max, 2000), ...(json ? { responseMimeType: 'application/json' } : {}) }
  };
  if (sys) body.system_instruction = { parts: [{ text: sys }] };
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + (env.GEMINI_MODEL || 'gemini-3.5-flash-lite') + ':generateContent', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY }, body: JSON.stringify(body)
  });
  if (!r.ok) throw Object.assign(new Error('Gemini ' + r.status + ': ' + (await r.text()).slice(0, 200)), { status: r.status });
  const j = await r.json();
  return (j.candidates && j.candidates[0] && j.candidates[0].content.parts.map(p => p.text || '').join('')) || '';
}

async function deepseek(env, messages, json, max) {
  const body = { model: env.DEEPSEEK_MODEL || 'deepseek-flash', messages, temperature: 0.2, max_tokens: max, stream: false, thinking: { type: 'disabled' } };
  if (json) body.response_format = { type: 'json_object' };
  const go = () => fetch('https://api.deepseek.com/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.DEEPSEEK_KEY }, body: JSON.stringify(body) });
  let r = await go();
  if (r.status === 400) { delete body.thinking; r = await go(); }
  if (!r.ok) throw Object.assign(new Error('DeepSeek ' + r.status + ': ' + (await r.text()).slice(0, 200)), { status: r.status });
  return (await r.json()).choices[0].message.content;
}
