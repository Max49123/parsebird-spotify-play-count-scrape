// Relevé quotidien (cron Vercel) : lance Apify puis enregistre les résultats.
const { start, collect } = require('../lib/apify');
const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const ok = secret && (req.headers.authorization === 'Bearer ' + secret || req.query.secret === secret);
  if (!ok) return res.status(401).json({ error: 'unauthorized' });
  try {
    await collect().catch(() => {});             // enregistre un éventuel run précédent resté en attente
    const started = await start();
    let result = { state: 'running' };
    const t0 = Date.now();
    while (Date.now() - t0 < 45000) {            // attend jusqu'à 45 s ; sinon la page terminera l'enregistrement
      await sleep(5000);
      result = await collect();
      if (result.state !== 'running') break;
    }
    res.json({ started, result });
  } catch (e) { res.status(500).json({ error: String(e.message || e) }); }
};
