/* Trio — online via PeerJS (anfitrião autoritativo). Rating dos jogadores é informado no 'hello'. */
(function (g) {
  'use strict';
  const T = g.TRIO, PREFIX = 'trio-jogo-';
  const ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }, { urls: 'stun:stun.cloudflare.com:3478' }] };
  const VER = 1;
  let peer = null, conns = new Map(), toHost = null;
  function loadPeer() {
    return new Promise((res, rej) => {
      if (g.Peer) return res();
      const s = document.createElement('script');
      s.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
      s.onload = res; s.onerror = () => rej(new Error('Não foi possível carregar a biblioteca online (sem internet?)'));
      document.head.appendChild(s);
    });
  }
  const Net = T.Net = {
    role: null,
    close() { try { if (peer) peer.destroy(); } catch (e) { } peer = null; conns = new Map(); toHost = null; Net.role = null; },
    /* Anfitrião: cria sala; host = TRIO.Host */
    createRoom(host) {
      Net.close();
      const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
      return loadPeer().then(() => new Promise((res, rej) => {
        let tries = 0;
        const make = () => {
          const code = Array.from({ length: 5 }, () => L[(Math.random() * L.length) | 0]).join('');
          peer = new Peer(PREFIX + code, { debug: 0, config: ICE });
          peer.on('open', () => { Net.role = 'host'; host.code = code; wire(host); res(code); });
          peer.on('error', e => {
            if (e.type === 'unavailable-id' && tries++ < 6) { try { peer.destroy(); } catch (x) { } make(); }
            else rej(new Error('Erro de rede: ' + e.type));
          });
        };
        make();
      }));
    },
    broadcast(host) {
      const m = { t: 'st', s: host.snapshot() };
      conns.forEach(c => { if (c.open) c.send(m); });
    },
    join(code, name, rating, h) {
      Net.close(); code = String(code || '').trim().toUpperCase();
      return loadPeer().then(() => new Promise((res, rej) => {
        const tm = setTimeout(() => { rej(new Error('Tempo esgotado ao conectar.')); Net.close(); }, 15000);
        const fail = m => { clearTimeout(tm); rej(new Error(m)); };
        peer = new Peer({ debug: 0, config: ICE });
        peer.on('error', e => fail(e.type === 'peer-unavailable' ? 'Sala não encontrada. Confira o código.' : 'Erro de rede: ' + e.type));
        peer.on('open', () => {
          const c = peer.connect(PREFIX + code, { serialization: 'json', reliable: true });
          c.on('open', () => { toHost = c; Net.role = 'client'; c.send({ t: 'hello', name, rt: rating, v: VER }); });
          c.on('data', m => {
            if (m.t === 'welcome') { clearTimeout(tm); res({ id: m.id, code }); }
            else if (m.t === 'st') h.onSnap(m.s);
            else if (m.t === 'err') { fail(m.msg); }
          });
          c.on('close', () => { if (Net.role === 'client') { Net.role = null; h.onClose(); } });
          c.on('error', () => fail('Falha na conexão.'));
        });
      }));
    },
    send(m) { if (toHost && toHost.open) toHost.send(m); }
  };
  function wire(host) {
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { } });
    peer.on('connection', c => {
      let pid = -1;
      c.on('data', m => {
        if (m.t === 'hello') {
          if (m.v !== VER) { c.send({ t: 'err', msg: 'Versão do jogo diferente. Atualize a página.' }); return; }
          const rt = Math.max(100, Math.min(4000, +m.rt || 1000));
          pid = host.addPlayer(m.name, { rt });
          if (pid < 0) { c.send({ t: 'err', msg: 'Sala cheia (máx. 8).' }); return; }
          conns.set(pid, c); c.send({ t: 'welcome', id: pid }); host.emit();
        } else if (pid >= 0) {
          if (m.t === 'claim') host.claim(pid, m.ids);
          else if (m.t === 'hint') host.hint(pid);
        }
      });
      const gone = () => { if (pid >= 0) { conns.delete(pid); host.dropPlayer(pid); } };
      c.on('close', gone); c.on('error', gone);
    });
  }
})(window);
