// Lance l'acteur Apify "parsebird/spotify-play-count-scraper" et enregistre ses résultats.
const { cmd } = require('./redis');
const tracked = require('../tracked.json');

const ACTOR = 'parsebird~spotify-play-count-scraper';
const API = 'https://api.apify.com/v2';
const headers = () => ({ Authorization: 'Bearer ' + process.env.APIFY_TOKEN, 'Content-Type': 'application/json' });
const urls = () => [...(tracked.artists || []), ...(tracked.tracks || [])]
  .filter(u => /open\.spotify\.com\/(artist|track)\//.test(u));

// 1) Démarre un run (sans attendre) et note son identifiant.
async function start() {
  const list = urls();
  if (!list.length) throw new Error('tracked.json ne contient aucune URL Spotify valide');
  const r = await fetch(`${API}/acts/${ACTOR}/runs`, {
    method: 'POST', headers: headers(),
    body: JSON.stringify({
      urls: list, followAlbums: false, followSingles: false, followPopularReleases: false,
      scrapePreviewUrls: false, proxyConfiguration: { useApifyProxy: true }
    })
  });
  const j = await r.json();
  if (!r.ok || !j.data) throw new Error('Apify : ' + ((j.error && j.error.message) || r.status));
  const pending = { runId: j.data.id, date: new Date().toISOString().slice(0, 10) };
  await cmd('SET', 'pending', JSON.stringify(pending));
  return pending;
}

// 2) Si un run est terminé, enregistre ses résultats comme relevé du jour.
async function collect() {
  const raw = await cmd('GET', 'pending');
  if (!raw) return { state: 'none' };
  const p = JSON.parse(raw);
  const run = (await (await fetch(`${API}/actor-runs/${p.runId}`, { headers: headers() })).json()).data;
  if (!run) return { state: 'error' };
  if (run.status === 'READY' || run.status === 'RUNNING') return { state: 'running' };
  if (run.status !== 'SUCCEEDED') { await cmd('DEL', 'pending'); return { state: 'failed', status: run.status }; }

  const items = await (await fetch(`${API}/datasets/${run.defaultDatasetId}/items?format=json&clean=true`, { headers: headers() })).json();
  const snap = { a: {}, t: {} };           // a[id] = [nom, auditeurs, followers] ; t[id] = [titre, artiste, streams]
  const num = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
  for (const it of Array.isArray(items) ? items : []) {
    if (it.type === 'artist' && it.id) {
      snap.a[it.id] = [it.name, num(it.monthlyListeners), num(it.followers)];
      for (const t of it.topTracks || []) {
        const n = num(t.streamCount);
        if (t.id && n !== null) snap.t[t.id] = [t.name, it.name, n];
      }
    } else if (it.type === 'track' && it.id) {
      const n = num(it.streamCount);
      if (n === null) continue;
      const artist = (it.artists && it.artists[0] && it.artists[0].name) || (snap.t[it.id] && snap.t[it.id][1]) || '';
      snap.t[it.id] = [it.name, artist, n];
    }
  }
  if (!Object.keys(snap.a).length && !Object.keys(snap.t).length) {
    await cmd('DEL', 'pending');
    return { state: 'failed', status: 'EMPTY' };
  }
  await cmd('SET', 'snap:' + p.date, JSON.stringify(snap), 'EX', 60 * 60 * 24 * 400);
  await cmd('SADD', 'snap:dates', p.date);
  await cmd('DEL', 'pending');
  return { state: 'saved', date: p.date, artists: Object.keys(snap.a).length, tracks: Object.keys(snap.t).length };
}

module.exports = { start, collect };
