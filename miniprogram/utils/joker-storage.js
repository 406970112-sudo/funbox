const { getAccessToken, getStoredUser } = require('./auth');

function owner() {
  const id = getAccessToken() && getStoredUser()?.id;
  return id ? 'account.' + id : 'guest';
}

// A room is resumed with an authenticated sync. Only solo progress is stored here.
function storage(id) {
  const key = name => 'funbox.joker.v1.' + id + '.' + name;
  function read(name, fallback) {
    try { return wx.getStorageSync(key(name)) || fallback; } catch { return fallback; }
  }
  function write(name, value) {
    try { wx.setStorageSync(key(name), value); return true; } catch { return false; }
  }
  function reports() {
    const entries = read('history', []);
    return Array.isArray(entries) ? entries.filter(r => r && Number.isFinite(r.total) && Array.isArray(r.log) &&
      Array.isArray(r.team) && Array.isArray(r.standings)) : [];
  }
  function load() {
    const run = read('run', null);
    const state = run?.state;
    const saved = !run?.match && ['play', 'shop'].includes(state?.phase) && Array.isArray(state.hand) &&
      Array.isArray(state.deck) && Array.isArray(state.jokers) && Array.isArray(run.log) ? run : null;
    const history = reports();
    return { saved, history, best:history.reduce((n,r) => Math.max(n,r.total), Number(read('best',0)) || 0), prefs:read('prefs',{}) };
  }
  return { id, load, write, reports };
}

// Room results are already included in the server's paginated game history.
function soloHistory(userId, from) {
  if (!userId || owner() !== 'account.' + userId) return [];
  const since = from ? Date.parse(from) : 0;
  return storage('account.' + userId).reports()
    .filter(r => !r.standings.length && Number.isFinite(r.finishedAt) && r.finishedAt >= since)
    .map(r => ({
      id:'local-joker-' + r.id, gameType:'joker', finishedAt:r.finishedAt, durationMs:0,
      opponent:r.mode + ' · 本机', outcome:r.won ? 'win' : 'loss',
      details:{ solo:true, act:r.act, total:r.total, best:r.best, team:r.team.map(p=>p.name).join(' · ') },
    }));
}

module.exports = { owner, storage, soloHistory };
