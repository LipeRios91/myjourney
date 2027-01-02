// Firebase falso, fiel ao que importa: latência, offline (get falha, set
// fica pendente pra sempre), limite de 1 MiB por documento, transação com
// checagem de concorrência. O "servidor" vive no Node (window.__srv).
(() => {
  const TS = { __ts: true };
  const net = () => window.__online !== false;
  const lat = () => new Promise(r => setTimeout(r, window.__lat || 5));
  const never = () => new Promise(() => {});
  const wait = async () => { while (!net()) await new Promise(r => setTimeout(r, 30)); };
  const snap = (id, d) => ({ id, exists: !!d, data: () => d ? d.d : undefined, get ref() { return null; } });
  const doc = (path) => ({
    path, id: path.split('/').pop(),
    collection: (c) => col(path + '/' + c),
    async get() { await lat(); if (!net()) throw Object.assign(new Error('client is offline'), { code: 'unavailable' }); return snap(this.id, await window.__srv('get', path)); },
    async set(d) { await wait(); await lat(); return commit([['set', path, d]]); },
    async delete() { await wait(); return commit([['del', path]]); },
  });
  const col = (path) => { const q = { doc: (id) => doc(path + '/' + id), orderBy: () => q, limit: () => q,
    async get() { await lat(); if (!net()) throw Object.assign(new Error('offline'), { code: 'unavailable' }); const l = await window.__srv('list', path); return { docs: l.map(([id, d]) => ({ id, exists: true, data: () => d.d, ref: doc(path + '/' + id) })), empty: !l.length }; } }; return q; };
  const commit = async (ops, reads) => { const r = await window.__srv('commit', { ops: ops.map(o => [o[0], o[1], o[2] && JSON.parse(JSON.stringify(o[2]))]), reads }); if (r !== 'ok') throw Object.assign(new Error(r), { code: r }); };
  const fs = {
    collection: col,
    batch: () => { const ops = []; return { set: (r, d) => ops.push(['set', r.path, d]), delete: (r) => ops.push(['del', r.path]), async commit() { await wait(); await lat(); return commit(ops); } }; },
    async runTransaction(fn) { for (let i = 0; i < 5; i++) { if (!net()) { await lat(); throw Object.assign(new Error('offline'), { code: 'unavailable' }); }
      const reads = {}, ops = []; const t = { async get(r) { await lat(); if (!net()) throw Object.assign(new Error('offline'), { code: 'unavailable' }); const d = await window.__srv('get', r.path); reads[r.path] = d ? d.v : 0; return snap(r.id, d); }, set: (r, d) => { ops.push(['set', r.path, d]); return t; }, delete: (r) => { ops.push(['del', r.path]); return t; } };
      const out = await fn(t); await lat(); if (!net()) throw Object.assign(new Error('offline'), { code: 'unavailable' });
      try { await commit(ops, reads); if (window.__loseAck) { window.__loseAck = false; return never(); } return out; } catch (e) { if (e.code !== 'aborted') throw e; } } throw Object.assign(new Error('aborted'), { code: 'aborted' }); },
  };
  const user = { uid: 'u1', email: 'eu@teste' };
  const auth = { onAuthStateChanged: (cb) => { setTimeout(() => cb(localStorage.getItem('__signed') ? user : null), 0); return () => {}; }, getRedirectResult: async () => ({ user: null }), signInWithCredential: async (c) => { window.__cred = c; localStorage.setItem('__signed', '1'); return { user }; }, signInWithPopup: async () => { localStorage.setItem('__signed', '1'); return { user }; }, signOut: async () => localStorage.removeItem('__signed') };
  window.firebase = { initializeApp: () => ({}), firestore: () => fs, auth: () => auth };
  window.firebase.firestore.FieldValue = { serverTimestamp: () => TS }; window.firebase.auth.GoogleAuthProvider = function () {}; window.firebase.auth.GoogleAuthProvider.credential = (t) => ({ idToken: t });
})();
