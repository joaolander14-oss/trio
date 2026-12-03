/* Trio — regras e anfitrião do jogo (sem DOM: testável em Node).
   Carta: id 0..80 = qtd + 3*preench + 9*forma + 27*cor  (cada dígito 0..2) */
(function (g) {
  'use strict';
  const T = g.TRIO = g.TRIO || {};
  const W = [1, 3, 9, 27];
  T.COLORS = ['#ef4444', '#22c55e', '#a855f7', '#f59e0b', '#06b6d4', '#ec4899', '#84cc16', '#f97316'];
  T.attrs = id => [id % 3, ((id / 3) | 0) % 3, ((id / 9) | 0) % 3, (id / 27) | 0];
  T.isTrio = function (a, b, c) {
    if (a === b || b === c || a === c) return false;
    const A = T.attrs(a), B = T.attrs(b), C = T.attrs(c);
    for (let i = 0; i < 4; i++) if ((A[i] + B[i] + C[i]) % 3) return false;
    return true;
  };
  T.third = function (a, b) {
    const A = T.attrs(a), B = T.attrs(b); let r = 0;
    for (let i = 0; i < 4; i++) r += ((6 - A[i] - B[i]) % 3) * W[i];
    return r;
  };
  T.findTrios = function (table) {
    const pos = new Map(); table.forEach((id, i) => pos.set(id, i));
    const out = [];
    for (let i = 0; i < table.length; i++) for (let j = i + 1; j < table.length; j++) {
      const k = pos.get(T.third(table[i], table[j]));
      if (k !== undefined && k > j) out.push([table[i], table[j], table[k]]);
    }
    return out;
  };
  T.BOTRT = { facil: 800, medio: 1100, dificil: 1400, mestre: 1700 };
  T.TIERS = [[0, 'Bronze', '#b4783c'], [900, 'Prata', '#aab4c0'], [1100, 'Ouro', '#f5c242'], [1300, 'Platina', '#5ee0d0'], [1500, 'Diamante', '#6ab7ff'], [1700, 'Mestre', '#d66bff']];
  T.tier = r => { let t = T.TIERS[0]; for (const x of T.TIERS) if (r >= x[0]) t = x; return t; };
  /* Rating: Elo por pares com vitória ponderada pela margem de trios + bônus de
     participação, precisão, velocidade; penalidade por dicas. snap = snapshot final. */
  T.rate = function (snap, me, games) {
    const P = snap.players, m = P.find(p => p.id === me);
    const others = P.filter(p => p.id !== me);
    if (!m || !others.length) return null;
    const K = games < 10 ? 40 : 24;
    let sumS = 0, sumE = 0;
    others.forEach(o => {
      sumE += 1 / (1 + Math.pow(10, (o.rt - m.rt) / 400));
      sumS += 0.5 + 0.5 * Math.tanh((m.score - o.score) / 5);
    });
    const n = others.length;
    const elo = K * (sumS - sumE) / n * 1.3;
    const total = P.reduce((a, p) => a + p.found, 0) || 1;
    const share = m.found / total, fair = 1 / P.length;
    const part = Math.max(-4, Math.min(6, (share - fair) * 24));
    const att = m.found + m.miss;
    const acc = att ? m.found / att : 1;
    const accB = att >= 3 ? (acc - 0.85) * 12 : 0;
    const pace = m.found ? (snap.t / Math.max(1, m.found)) : 99;
    const speedB = m.found >= 3 ? Math.max(-3, Math.min(4, (14 - pace) * 0.35)) : 0;
    const hintP = -m.hints * 1.5;
    const raw = elo + part + accB + speedB + hintP;
    const delta = Math.round(Math.max(-40, Math.min(48, raw)));
    return { delta, before: m.rt, after: Math.max(100, m.rt + delta),
      parts: [['Resultado vs rivais (Elo)', elo], ['Parte dos trios', part], ['Precisão ' + Math.round(acc * 100) + '%', accB], ['Ritmo ' + pace.toFixed(1) + 's/trio', speedB], ['Dicas', hintP]] };
  };
  const rnd = (a, b) => a + Math.random() * (b - a);
  T.shuffle = function (a) { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  T.LEVELS = { facil: [14, 26, 'Fácil'], medio: [7, 13, 'Médio'], dificil: [3.5, 7, 'Difícil'], mestre: [1.8, 3.5, 'Mestre'] };
  const BOTNAMES = ['Ana', 'Beto', 'Cida', 'Duda', 'Edu', 'Fabi', 'Gabi', 'Hugo'];

  class Host {
    constructor() {
      this.players = []; this.nextId = 0; this.ph = 'lobby';
      this.opts = { hints: true, level: 'medio' };
      this.ev = []; this.seq = 0; this.onChange = null;
      this.table = []; this.deck = []; this.t = 0; this.last = null; this.solo = false; this.code = '';
    }
    emit() { if (this.onChange) this.onChange(); }
    push(e) { e.q = ++this.seq; this.ev.push(e); if (this.ev.length > 12) this.ev.shift(); }
    byId(id) { return this.players.find(p => p.id === id); }
    addPlayer(name, o) {
      o = o || {};
      if (this.players.length >= 8) return -1;
      const id = this.nextId++;
      let col = 0; while (this.players.some(p => p.col === col)) col++;
      this.players.push({ id, name: String(name || 'Jogador').slice(0, 14), col, bot: !!o.bot, lvl: o.lvl || 'medio', rt: o.bot ? T.BOTRT[o.lvl || 'medio'] : (o.rt || 1000), score: 0, found: 0, miss: 0, hints: 0, pen: 0, on: true, tm: 0, ht: null, hn: 0 });
      return id;
    }
    addBot(lvl) {
      const used = new Set(this.players.map(p => p.name));
      const nm = BOTNAMES.find(n => !used.has(n + ' 🤖')) || 'Bot';
      return this.addPlayer(nm + ' 🤖', { bot: true, lvl: lvl || this.opts.level });
    }
    dropPlayer(id) {
      const p = this.byId(id); if (!p) return;
      if (this.ph === 'lobby') this.players = this.players.filter(x => x.id !== id); else p.on = false;
      this.emit();
    }
    start() {
      this.ph = 'play'; this.deck = T.shuffle(Array.from({ length: 81 }, (_, i) => i));
      this.table = this.deck.splice(0, 12); this.t = 0; this.last = null; this.ev = [];
      this.solo = this.players.filter(p => !p.bot).length === 1 && this.players.length === 1;
      this.players.forEach(p => { p.score = p.found = p.miss = p.hints = p.pen = 0; p.ht = null; p.hn = 0; p.tm = rnd.apply(null, T.LEVELS[p.lvl].slice(0, 2)); });
      this.settle(true); this.emit();
    }
    toLobby() { this.ph = 'lobby'; this.players = this.players.filter(p => p.on); this.table = []; this.deck = []; this.emit(); }
    settle(silent) {
      while (T.findTrios(this.table).length === 0 && this.deck.length >= 3) {
        this.table.push(...this.deck.splice(0, 3)); if (!silent) this.push({ k: 'more', n: 3 });
      }
      if (T.findTrios(this.table).length === 0) { this.ph = 'over'; this.push({ k: 'end' }); }
    }
    claim(pid, ids) {
      const p = this.byId(pid);
      if (this.ph !== 'play' || !p) return { ok: false, r: 'fase' };
      if (!Array.isArray(ids) || ids.length !== 3 || new Set(ids).size !== 3) return { ok: false, r: 'inv' };
      if (!ids.every(i => this.table.includes(i))) return { ok: false, r: 'late' };
      if (!T.isTrio(ids[0], ids[1], ids[2])) {
        p.score--; p.miss++; this.push({ k: 'miss', p: pid, ids }); this.emit(); return { ok: false, r: 'miss' };
      }
      p.score++; p.found++;
      const old = this.table, n = old.length;
      const idx = ids.map(i => old.indexOf(i)).sort((a, b) => a - b);
      let nt = old.slice();
      if (n <= 12 && this.deck.length >= 3) idx.forEach(i => { nt[i] = this.deck.shift(); });
      else {
        const newLen = n - 3, tail = old.slice(newLen).filter(i => !ids.includes(i));
        nt = old.slice(0, newLen); let k = 0;
        idx.forEach(i => { if (i < newLen) nt[i] = tail[k++]; });
      }
      this.table = nt; this.last = { p: pid, ids };
      this.push({ k: 'trio', p: pid, ids });
      this.players.forEach(x => { if (x.ht && !x.ht.every(i => nt.includes(i))) { x.ht = null; x.hn = 0; } });
      this.settle(false); this.emit(); return { ok: true };
    }
    hint(pid) {
      const p = this.byId(pid);
      if (this.ph !== 'play' || !p || !this.opts.hints) return;
      if (!p.ht || !p.ht.every(i => this.table.includes(i))) {
        const all = T.findTrios(this.table); p.ht = all[(Math.random() * all.length) | 0]; p.hn = 0;
      }
      if (p.hn >= 2) return;
      p.hn++; p.hints++;
      if (this.solo) p.pen += 10; else p.score--;
      this.push({ k: 'hint', p: pid, ids: p.ht.slice(0, p.hn) }); this.emit();
    }
    tick(dt) {
      if (this.ph !== 'play') return;
      this.t += dt;
      for (const p of this.players) {
        if (!p.bot) continue;
        p.tm -= dt;
        if (p.tm <= 0) {
          const L = T.LEVELS[p.lvl]; p.tm = rnd(L[0], L[1]);
          const all = T.findTrios(this.table);
          if (all.length) this.claim(p.id, all[(Math.random() * all.length) | 0]);
          if (this.ph !== 'play') break;
        }
      }
    }
    snapshot() {
      return {
        ph: this.ph, t: this.t, deck: this.deck.length, table: this.table.slice(), solo: this.solo, code: this.code,
        opts: this.opts, last: this.last, ev: this.ev.slice(), q: this.seq,
        players: this.players.map(p => ({ id: p.id, name: p.name, col: p.col, bot: p.bot, lvl: p.lvl, rt: p.rt, score: p.score, found: p.found, miss: p.miss, hints: p.hints, pen: p.pen, on: p.on }))
      };
    }
  }
  T.Host = Host;
  if (typeof module !== 'undefined') module.exports = T;
})(typeof window !== 'undefined' ? window : globalThis);
