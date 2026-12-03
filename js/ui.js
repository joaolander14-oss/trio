/* Trio — interface */
(function () {
  'use strict';
  const T = TRIO, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('trio.' + k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('trio.' + k, JSON.stringify(v)); } catch (e) { } } };
  let prof = Object.assign({ name: '', rt: 1000, games: 0, wins: 0, peak: 1000, best: 0 }, store.get('prof', {}));
  const opt = Object.assign({ snd: true, alt: false, key: !matchMedia('(hover:none)').matches }, store.get('opt', {}));
  const saveProf = () => store.set('prof', prof);
  /* ---------- cartas ---------- */
  const SH = ['M-34,0 L0,-15 L34,0 L0,15 Z', 'M-20,-15 H20 A15,15 0 0 1 20,15 H-20 A15,15 0 0 1 -20,-15 Z',
    'M-32,6 C-35,-10 -20,-17 -7,-9 C3,-3 10,-5 19,-12 C31,-21 38,-6 33,6 C31,15 20,17 8,10 C-2,4 -10,6 -19,13 C-30,20 -33,14 -32,6 Z'];
  const YS = [[70], [52, 88], [34, 70, 106]];
  const cardCache = {};
  function svg(id) {
    if (cardCache[id]) return cardCache[id];
    const [n, f, s, c] = T.attrs(id);
    const sty = f === 0 ? 'fill:var(--c' + c + ')' : f === 1 ? 'fill:url(#sp' + c + ')' : 'fill:none';
    let h = '<svg viewBox="0 0 100 140">';
    YS[n].forEach(y => { h += '<path transform="translate(50 ' + y + ') scale(.9)" d="' + SH[s] + '" style="' + sty + ';stroke:var(--c' + c + ');stroke-width:2.6;stroke-linejoin:round"/>'; });
    return cardCache[id] = h + '</svg>';
  }
  function cardEl(id, cls) { const d = document.createElement('div'); d.className = 'card ' + (cls || ''); d.dataset.id = id; d.innerHTML = svg(id) + '<span class="k"></span>'; return d; }
  /* ---------- estado ---------- */
  let host = null, role = null /* local|host|client */, me = 0, snap = null, sel = [], hintIds = [], lastQ = 0, timer = null, mode = null, rated = false, tBase = 0, tAt = 0;
  const KEYS = ['qwertyu', 'asdfghj', 'zxcvbnm'];
  function show(id) { $$('.screen').forEach(s => s.classList.toggle('on', s.id === id)); }
  function toast(m, ms) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), ms || 1800); }
  function modal(html) { $('#mbox').innerHTML = html; $('#modal').classList.add('on'); }
  function closeModal() { $('#modal').classList.remove('on'); }
  const fmt = s => { s = Math.max(0, Math.round(s)); return ((s / 60) | 0) + ':' + String(s % 60).padStart(2, '0'); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const myName = () => (prof.name || '').trim() || 'Jogador';
  /* ---------- sons ---------- */
  let ac = null;
  function beep(f, d, type, v, when) {
    if (!opt.snd) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + (when || 0);
      o.type = type || 'sine'; o.frequency.value = f; g.gain.setValueAtTime(v || .12, t0); g.gain.exponentialRampToValueAtTime(.001, t0 + d);
      o.connect(g); g.connect(ac.destination); o.start(t0); o.stop(t0 + d);
    } catch (e) { }
  }
  const sfx = {
    sel: () => beep(520, .06, 'triangle'), ok: () => [523, 659, 784].forEach((f, i) => beep(f, .16, 'triangle', .14, i * .08)),
    other: () => beep(330, .12, 'sine', .07), bad: () => beep(150, .3, 'sawtooth', .1), more: () => beep(400, .1, 'square', .05), end: () => [392, 523, 659, 784].forEach((f, i) => beep(f, .25, 'triangle', .14, i * .12))
  };
  /* ---------- perfil / menu ---------- */
  function paintMenu() {
    $('#nm').value = prof.name;
    const tr = T.tier(prof.rt);
    $('#rk').innerHTML = '<span style="color:' + tr[2] + '">◆ ' + tr[1] + '</span> · ' + prof.rt + ' pts';
    $('#stats').textContent = prof.games + ' partidas ranqueadas · ' + prof.wins + ' vitórias · pico ' + prof.peak + (prof.best ? ' · melhor solo ' + fmt(prof.best) : '');
    document.body.classList.toggle('alt', opt.alt); document.body.classList.toggle('nokeys', !opt.key);
    $('#o-snd').checked = opt.snd; $('#o-alt').checked = opt.alt; $('#o-key').checked = opt.key;
    $('#b-snd').textContent = opt.snd ? '🔊' : '🔇';
    const lg = $('#lg'); if (!lg.children.length) [0, 40, 80].forEach(id => lg.appendChild(cardEl(id, 'mini')));
  }
  /* ---------- sessão ---------- */
  function endSession() {
    clearInterval(timer); timer = null; if (T.Net) T.Net.close(); host = null; role = null; snap = null; sel = []; hintIds = []; closeModal();
  }
  function startHost(r) {
    role = r; host = new T.Host(); me = host.addPlayer(myName(), { rt: prof.rt });
    host.onChange = () => { const s = host.snapshot(); if (role === 'host') T.Net.broadcast(host); onSnap(s); };
    let n = 0;
    timer = setInterval(() => { host.tick(.2); if (role === 'host' && ++n % 25 === 0) T.Net.broadcast(host); }, 200);
  }
  function act(type, data) {
    if (role === 'client') T.Net.send(Object.assign({ t: type }, data)); else if (host) { if (type === 'claim') host.claim(me, data.ids); else if (type === 'hint') host.hint(me); }
  }
  /* ---------- snapshots ---------- */
  function onSnap(s) {
    const prev = snap; snap = s; tBase = s.t; tAt = performance.now();
    if (s.ph === 'lobby') { rated = false; lastQ = s.q; show('s-lobby'); paintLobby(); return; }
    if (!prev || prev.ph === 'lobby') { lastQ = s.q > 12 ? s.q - 12 : 0; sel = []; hintIds = []; show('s-game'); closeModal(); $('#board').innerHTML = ''; }
    s.ev.filter(e => e.q > lastQ).forEach(handleEv); lastQ = s.q;
    sel = sel.filter(i => s.table.includes(i)); hintIds = hintIds.filter(i => s.table.includes(i));
    paintGame();
    if (s.ph === 'over' && (!prev || prev.ph !== 'over')) setTimeout(showResult, 700);
  }
  const pname = id => { const p = snap.players.find(x => x.id === id); return p ? p.name : '?'; };
  function handleEv(e) {
    if (e.k === 'trio') {
      if (e.p === me) { sfx.ok(); toast('Trio! +1'); } else { sfx.other(); toast(pname(e.p) + ' achou um trio'); }
    } else if (e.k === 'miss') {
      if (e.p === me) { sfx.bad(); toast('Não é trio! −1'); e.ids.forEach(i => { const el = $('.card[data-id="' + i + '"]'); if (el) { el.classList.add('bad'); setTimeout(() => el.classList.remove('bad'), 500); } }); }
    } else if (e.k === 'more') { sfx.more(); toast('Sem trio na mesa: +3 cartas'); }
    else if (e.k === 'hint' && e.p === me) hintIds = e.ids.slice();
    else if (e.k === 'end') sfx.end();
  }
  /* ---------- tabuleiro ---------- */
  function paintGame() {
    const s = snap, tb = s.table, board = $('#board');
    const have = new Map(); [...board.children].forEach(el => have.set(+el.dataset.id, el));
    have.forEach((el, id) => { if (!tb.includes(id)) { el.remove(); have.delete(id); } });
    const myCol = T.COLORS[(s.players.find(p => p.id === me) || { col: 0 }).col];
    tb.forEach((id, i) => {
      let el = have.get(id); if (!el) { el = cardEl(id, 'deal'); board.appendChild(el); setTimeout(() => el.classList.remove('deal'), 400); }
      el.style.gridColumn = ((i / 3) | 0) + 1; el.style.gridRow = (i % 3) + 1;
      el.classList.toggle('sel', sel.includes(id)); el.classList.toggle('hint', hintIds.includes(id));
      el.style.setProperty('--pc', myCol);
      el.querySelector('.k').textContent = (KEYS[i % 3][(i / 3) | 0] || '');
    });
    fit();
    const pl = s.players.slice().sort((a, b) => b.score - a.score);
    $('#score').innerHTML = pl.map(p => '<div class="chip' + (p.id === me ? ' me' : '') + (p.on ? '' : ' off') + '"><span class="dot" style="background:' + T.COLORS[p.col] + '"></span>' + esc(p.name) + (s.solo ? '' : ' <small style="color:var(--mu)">' + p.rt + '</small>') + ' <b>' + p.score + '</b></div>').join('');
    $('#g-deck').textContent = 'Monte: ' + s.deck + ' · Mesa: ' + tb.length;
    $('#g-code').textContent = s.code ? 'Sala ' + s.code : '';
    $('#b-hint').style.display = s.opts.hints && s.ph === 'play' ? '' : 'none';
    $('#b-hint').title = s.solo ? 'Dica: +10s no tempo' : 'Dica: −1 ponto';
    const L = $('#last');
    if (s.last) { L.innerHTML = '<span class="dot" style="background:' + T.COLORS[(s.players.find(p => p.id === s.last.p) || { col: 0 }).col] + '"></span>' + esc(pname(s.last.p)) + ': '; s.last.ids.forEach(id => L.appendChild(cardEl(id, 'mini'))); } else L.innerHTML = '';
    $('#g-msg').textContent = s.ph === 'over' ? 'Fim de jogo!' : (s.solo ? 'Clique em 3 cartas' + (opt.key ? ' (ou use as teclas)' : '') : '');
  }
  function fit() {
    const b = $('#board'), n = snap ? snap.table.length : 12, cols = Math.max(4, Math.ceil(n / 3)), gap = 10;
    const W = b.clientWidth, H = b.clientHeight; if (!W || !H) return;
    const cw = Math.max(40, Math.min((W - gap * (cols - 1)) / cols, ((H - gap * 2) / 3) * 63 / 88, 130));
    b.style.setProperty('--cw', cw + 'px'); b.style.setProperty('--gap', gap + 'px');
  }
  addEventListener('resize', fit);
  function pick(id) {
    if (!snap || snap.ph !== 'play') return;
    const k = sel.indexOf(id); if (k >= 0) sel.splice(k, 1); else sel.push(id);
    sfx.sel();
    if (sel.length === 3) { const ids = sel.slice(); sel = []; act('claim', { ids }); }
    paintGame();
  }
  $('#board').addEventListener('click', e => { const c = e.target.closest('.card'); if (c) pick(+c.dataset.id); });
  addEventListener('keydown', e => {
    if (!$('#s-game').classList.contains('on') || !snap || e.ctrlKey || e.metaKey || e.target.tagName === 'INPUT') return;
    if (e.key === 'Escape') { sel = []; paintGame(); return; }
    if (e.key === '1') { act('hint', {}); return; }
    const k = e.key.toLowerCase();
    for (let r = 0; r < 3; r++) { const c = KEYS[r].indexOf(k); if (c >= 0) { const id = snap.table[c * 3 + r]; if (id !== undefined) pick(id); return; } }
  });
  setInterval(() => {
    if (!snap || snap.ph !== 'play') return;
    const t = tBase + (performance.now() - tAt) / 1000 + (snap.solo ? (snap.players[0].pen || 0) : 0);
    $('#g-time').textContent = fmt(t);
  }, 250);
  /* ---------- lobby ---------- */
  function paintLobby() {
    const s = snap, isHost = role !== 'client';
    $('#lb-title').textContent = role === 'local' ? 'Contra bots' : 'Sala online';
    $('#lb-code').innerHTML = s.code ? s.code + '<small>toque para copiar o link da sala</small>' : ''; $('#lb-code').style.display = s.code ? '' : 'none';
    $('#lb-plist').innerHTML = s.players.map(p => '<div class="pl"><span class="dot" style="background:' + T.COLORS[p.col] + '"></span><span class="nm">' + esc(p.name) + (p.id === me ? ' (você)' : '') + '</span><span class="rt">' + (p.bot ? T.LEVELS[p.lvl][2] + ' · ' : '') + '◆ ' + p.rt + '</span>' + (isHost && p.bot ? '<button data-rm="' + p.id + '">✕</button>' : '') + '</div>').join('');
    $('#lb-host').style.display = isHost ? '' : 'none';
    $('#lb-hint').checked = s.opts.hints;
    $('#lb-start').style.display = isHost ? '' : 'none'; $('#lb-start').disabled = s.players.length < 1;
    $('#lb-wait').textContent = isHost ? (role === 'host' ? 'Partida ranqueada se houver 2+ humanos.' : '') : 'Aguardando o anfitrião iniciar…';
  }
  $('#lb-plist').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { host.players = host.players.filter(p => p.id !== +b.dataset.rm); host.emit(); } });
  $('#lb-code').addEventListener('click', () => { const u = location.origin + location.pathname + '?sala=' + snap.code; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => toast('Link copiado!'), () => toast(u, 4000)); });
  $('#lb-hint').addEventListener('change', e => { if (host) { host.opts.hints = e.target.checked; host.emit(); } });
  /* ---------- resultado + rating ---------- */
  function showResult() {
    const s = snap; if (!s || s.ph !== 'over') return;
    const pl = s.players.slice().sort((a, b) => b.score - a.score || b.found - a.found);
    const top = pl[0].score;
    const winners = pl.filter(p => p.score === top).map(p => p.id);
    let h = '<h3>' + (s.solo ? 'Fim! ' + fmt(s.t + (s.players[0].pen || 0)) : winners.includes(me) ? '🏆 Você venceu!' : 'Vencedor: ' + esc(pname(winners[0]))) + '</h3>';
    if (s.solo) {
      const tm = Math.round(s.t + (s.players[0].pen || 0)); h += '<p>' + s.players[0].found + ' trios · ' + s.players[0].miss + ' erros · ' + s.players[0].hints + ' dicas (+' + s.players[0].pen + 's)</p>';
      if (!prof.best || tm < prof.best) { prof.best = tm; saveProf(); h += '<p class="pos">Novo recorde pessoal!</p>'; } else h += '<p>Recorde: ' + fmt(prof.best) + '</p>';
    } else {
      h += pl.map((p, i) => '<div class="rank' + (p.id === me ? ' me' : '') + '"><span class="dot" style="background:' + T.COLORS[p.col] + '"></span>' + (i + 1) + '. ' + esc(p.name) + ' <small style="color:var(--mu)">' + p.found + ' trios · ' + p.miss + ' erros</small><b>' + p.score + '</b></div>').join('');
      const humans = s.players.filter(p => !p.bot).length;
      if (role !== 'local' && humans >= 2 && !rated) {
        rated = true;
        const r = T.rate(s, me, prof.games);
        if (r) {
          prof.rt = r.after; prof.games++; if (winners.length === 1 && winners[0] === me) prof.wins++; prof.peak = Math.max(prof.peak, prof.rt); saveProf();
          const tr = T.tier(r.after);
          h += '<div class="delta ' + (r.delta >= 0 ? 'pos' : 'neg') + '">' + (r.delta >= 0 ? '+' : '') + r.delta + ' rating</div><p style="text-align:center;margin:0">' + r.before + ' → <b style="color:' + tr[2] + '">' + r.after + ' · ' + tr[1] + '</b></p><div class="br">' +
            r.parts.map(p => '<div><span>' + p[0] + '</span><span class="' + (p[1] >= 0 ? 'pos' : 'neg') + '">' + (p[1] >= 0 ? '+' : '') + p[1].toFixed(1) + '</span></div>').join('') + '</div>';
        }
      } else if (role === 'local') h += '<p class="mut">Contra bots não vale rating — jogue online com outras pessoas.</p>';
    }
    h += '<div class="row">' + (role === 'client' ? '<span class="mut">Aguardando o anfitrião…</span>' : '<button class="big" data-a="again">Jogar de novo</button>') + '<button data-a="leave">Sair</button></div>';
    modal(h); paintMenu();
  }
  /* ---------- como jogar ---------- */
  function rules() {
    const ex = ids => '<div class="ex">' + ids.map(i => cardEl(i, 'mini').outerHTML).join('') + '</div>';
    const id = (n, f, s, c) => n + 3 * f + 9 * s + 27 * c;
    modal('<h3>Como jogar</h3><p>Cada carta tem 4 características: <b>quantidade</b> (1-3), <b>forma</b> (losango, oval, onda), <b>preenchimento</b> (cheio, listrado, vazio) e <b>cor</b> (vermelho, verde, roxo).</p>' +
      '<p>Um <b>trio</b> são 3 cartas em que, para cada característica, as três são <b>todas iguais</b> ou <b>todas diferentes</b>.</p>' +
      '<p class="pos">É trio — tudo diferente:</p>' + ex([id(0, 0, 0, 0), id(1, 1, 1, 1), id(2, 2, 2, 2)]) +
      '<p class="pos">É trio — só a cor varia:</p>' + ex([id(1, 0, 1, 0), id(1, 0, 1, 1), id(1, 0, 1, 2)]) +
      '<p class="neg">Não é trio — duas ovais e um losango:</p>' + ex([id(0, 2, 1, 1), id(1, 2, 1, 1), id(2, 2, 0, 1)]) +
      '<p>Todos jogam ao mesmo tempo: toque 3 cartas. Acertou: +1 e a mesa repõe 3 cartas. Errou: −1. Se não houver trio na mesa, o jogo abre mais 3. Acaba quando o monte esgota e não há mais trios.</p>' +
      '<p><b>Rating (online):</b> ao fim de cada partida com 2+ humanos seu rating muda conforme: posição e margem de trios contra o rating dos rivais (Elo), sua parte dos trios, precisão, ritmo (s/trio) e dicas usadas. Faixas: Bronze, Prata (900), Ouro (1100), Platina (1300), Diamante (1500), Mestre (1700).</p>' +
      '<p>Teclas: Q-U / A-J / Z-M escolhem cartas por posição; 1 = dica; Esc limpa.</p><button data-a="close">Entendi</button>');
  }
  /* ---------- treino ---------- */
  let streak = 0, tAns = 0;
  function trainNew() {
    const a = (Math.random() * 81) | 0; let b; do b = (Math.random() * 81) | 0; while (b === a);
    tAns = T.third(a, b); const set = new Set([tAns, a, b]); while (set.size < 6) set.add((Math.random() * 81) | 0);
    $('#t-pair').innerHTML = ''; [a, b].forEach(i => $('#t-pair').appendChild(cardEl(i)));
    $('#t-opts').innerHTML = ''; T.shuffle([...set].filter(x => x !== a && x !== b).concat([...set].filter(x => x === a || x === b).slice(0, 0))).slice(0, 6).forEach(i => $('#t-opts').appendChild(cardEl(i)));
    if (![...$('#t-opts').children].some(c => +c.dataset.id === tAns)) $('#t-opts').lastChild.replaceWith(cardEl(tAns));
    $('#t-msg').textContent = ''; $('#t-streak').textContent = 'Sequência: ' + streak; $('#t-best').textContent = 'Recorde: ' + store.get('tbest', 0);
  }
  $('#t-opts').addEventListener('click', e => {
    const c = e.target.closest('.card'); if (!c || c.classList.contains('ok') || c.classList.contains('no')) return;
    if (+c.dataset.id === tAns) { c.classList.add('ok'); sfx.ok(); streak++; if (streak > store.get('tbest', 0)) store.set('tbest', streak); setTimeout(trainNew, 600); }
    else { c.classList.add('no'); sfx.bad(); streak = 0; $('#t-msg').textContent = 'Não era essa. A correta está marcada.'; [...$('#t-opts').children].find(x => +x.dataset.id === tAns).classList.add('ok'); $('#t-streak').textContent = 'Sequência: 0'; setTimeout(trainNew, 1600); }
  });
  /* ---------- ações ---------- */
  function online(fn) { $('#on-msg').textContent = 'Conectando…'; return fn().catch(e => { $('#on-msg').textContent = e.message; endSession(); }); }
  function joinRoom(code) {
    prof.name = $('#nm').value; saveProf();
    online(() => T.Net.join(code, myName(), prof.rt, { onSnap: s => { role = 'client'; onSnap(s); }, onClose: () => { toast('Conexão encerrada pelo anfitrião', 3000); endSession(); show('s-menu'); paintMenu(); } }).then(r => { role = 'client'; me = r.id; }));
  }
  const A = {
    menu() { endSession(); show('s-menu'); paintMenu(); },
    solo() { endSession(); startHost('local'); host.opts.hints = true; host.start(); },
    bots() { endSession(); startHost('local'); host.addBot('medio'); host.addBot('medio'); host.emit(); },
    online() { endSession(); $('#on-msg').textContent = ''; show('s-online'); },
    train() { streak = 0; show('s-train'); trainNew(); },
    rules, close: closeModal,
    host() { endSession(); startHost('host'); host.opts.hints = false; online(() => T.Net.createRoom(host).then(() => host.emit())); },
    join() { endSession(); joinRoom($('#code').value); },
    addbot() { host.addBot($('#lb-lvl').value); host.opts.level = $('#lb-lvl').value; host.emit(); },
    start() { host.start(); },
    again() { closeModal(); host.toLobby(); },
    leave() { A.menu(); },
    hint() { act('hint', {}); },
    snd() { opt.snd = !opt.snd; store.set('opt', opt); paintMenu(); }
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && A[b.dataset.a]) { prof.name = $('#nm').value || prof.name; saveProf(); A[b.dataset.a](); } });
  $('#nm').addEventListener('input', e => { prof.name = e.target.value; saveProf(); });
  [['#o-snd', 'snd'], ['#o-alt', 'alt'], ['#o-key', 'key']].forEach(([s, k]) => $(s).addEventListener('change', e => { opt[k] = e.target.checked; store.set('opt', opt); paintMenu(); }));
  window.TRIOUI = { get snap() { return snap; }, get host() { return host; }, rate: T.rate, prof };
  paintMenu();
  const q = new URLSearchParams(location.search).get('sala');
  if (q) { A.online(); $('#code').value = q.toUpperCase(); }
})();
