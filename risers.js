// Renvoie l'historique des relevés (séries par artiste et par titre) pour la page.
const { cmd } = require('../lib/redis');
const { collect } = require('../lib/apify');

module.exports = async (req, res) => {
  const pass = process.env.SITE_PASSWORD;
  if (pass && req.headers['x-pass'] !== pass) return res.status(401).json({ error: 'password' });
  try {
    await collect().catch(() => {});             // termine un relevé en attente s'il y en a un
    const dates = ((await cmd('SMEMBERS', 'snap:dates')) || []).sort().slice(-400);
    if (!dates.length) return res.json({ dates: [], a: [], t: [] });
    const vals = await cmd('MGET', ...dates.map(d => 'snap:' + d));
    const N = dates.length, A = {}, T = {};
    vals.forEach((v, i) => {
      if (!v) return;
      const s = JSON.parse(v);
      for (const [id, x] of Object.entries(s.a || {})) {
        const o = A[id] || (A[id] = { id, n: x[0], l: Array(N).fill(null), f: Array(N).fill(null) });
        o.n = x[0]; o.l[i] = x[1]; o.f[i] = x[2];
      }
      for (const [id, x] of Object.entries(s.t || {})) {
        const o = T[id] || (T[id] = { id, n: x[0], a: x[1], s: Array(N).fill(null) });
        o.n = x[0]; o.a = x[1] || o.a; o.s[i] = x[2];
      }
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ dates, a: Object.values(A), t: Object.values(T) });
  } catch (e) { res.status(500).json({ error: String(e.message || e) }); }
};
