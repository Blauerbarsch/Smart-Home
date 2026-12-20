// Minecraft-Server abfragen – „Server List Ping“ wie im Mehrspieler-Menü des Spiels (TCP, ohne Abhängigkeiten).
// Liefert: online, Spielerzahl, Namen (sofern der Server sie schickt), Version, MOTD, Symbol, Ping.
import net from 'node:net';
import { layout } from './store.js';
import * as chronik from './chronik.js';

function varint(n) {
  const out = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n) b |= 0x80;
    out.push(b);
  } while (n);
  return Buffer.from(out);
}
function readVarint(buf, pos) {
  let val = 0, shift = 0, b;
  do {
    if (pos >= buf.length) return null;
    b = buf[pos++];
    val |= (b & 0x7f) << shift;
    shift += 7;
  } while (b & 0x80 && shift < 35);
  return [val >>> 0, pos];
}
const packet = (...parts) => { const body = Buffer.concat(parts); return Buffer.concat([varint(body.length), body]); };
const mcString = (s) => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([varint(b.length), b]); };

/** MOTD in Text (Farbcodes § und JSON-Komponenten). */
export function motdText(d) {
  if (d == null) return '';
  if (typeof d === 'string') return d.replace(/§./g, '');
  let s = d.text || '';
  for (const e of d.extra || []) s += motdText(e);
  return s.replace(/§./g, '');
}

export function ping(host, port = 25565, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let buf = Buffer.alloc(0);
    let status = null;
    let t0 = 0;
    const done = (err, val) => { sock.destroy(); clearTimeout(timer); err ? reject(err) : resolve(val); };
    const timer = setTimeout(() => done(new Error('Keine Antwort')), timeout);
    sock.on('error', (e) => done(new Error(e.code === 'ECONNREFUSED' ? 'Verbindung abgelehnt (Server aus?)' : e.code === 'ENOTFOUND' ? 'Adresse unbekannt' : e.message)));
    sock.on('connect', () => {
      const port16 = Buffer.alloc(2); port16.writeUInt16BE(port);
      sock.write(packet(varint(0x00), varint(767), mcString(host), port16, varint(1))); // Handshake → Status
      sock.write(packet(varint(0x00)));                                                  // Status-Anfrage
    });
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const len = readVarint(buf, 0);
        if (!len || buf.length < len[1] + len[0]) return;
        const body = buf.subarray(len[1], len[1] + len[0]);
        buf = buf.subarray(len[1] + len[0]);
        const id = readVarint(body, 0);
        if (!id) return;
        if (id[0] === 0x00 && !status) {
          const sl = readVarint(body, id[1]);
          try { status = JSON.parse(body.subarray(sl[1], sl[1] + sl[0]).toString('utf8')); } catch { return done(new Error('Ungültige Antwort')); }
          t0 = Date.now();
          const pl = Buffer.alloc(8); pl.writeBigInt64BE(BigInt(t0));
          sock.write(packet(varint(0x01), pl));
        } else if (id[0] === 0x01 && status) {
          done(null, { status, ms: Date.now() - t0 });
        }
      }
    });
    // Manche Server beantworten den Ping nicht – dann reicht der Status
    sock.on('close', () => status && done(null, { status, ms: null }));
  });
}

const cache = new Map();
export async function query(host, port = 25565) {
  const key = `${host}:${port}`;
  const c = cache.get(key);
  if (c && Date.now() - c.t < 20000) return c.v;
  let v;
  try {
    const { status: s, ms } = await ping(host, Number(port) || 25565);
    v = {
      online: true, ms,
      version: s.version?.name || '', protocol: s.version?.protocol,
      players: { online: s.players?.online ?? 0, max: s.players?.max ?? 0, names: (s.players?.sample || []).map((p) => p.name).filter((n) => n && !/§/.test(n)) },
      motd: motdText(s.description).trim(),
      favicon: typeof s.favicon === 'string' && s.favicon.startsWith('data:image/') ? s.favicon : null,
      modded: Boolean(s.forgeData || s.modinfo || s.modpackData),
      mods: s.forgeData?.mods?.length || s.modinfo?.modList?.length || null,
    };
  } catch (e) {
    v = { online: false, error: e.message };
  }
  cache.set(key, { t: Date.now(), v });
  return v;
}

/** Wer kommt und geht? Für alle Minecraft-Kacheln jede Minute – Einträge in der Chronik. */
const seen = new Map();
export function startWatch() {
  const tick = async () => {
    const tiles = (layout().tabs || []).flatMap((t) => t.tiles || []).filter((t) => t.type === 'minecraft' && t.host);
    for (const t of tiles) {
      const key = `${t.host}:${t.port || 25565}`;
      const r = await query(t.host, t.port);
      const prev = seen.get(key);
      const name = t.title || 'Minecraft';
      if (prev) {
        if (prev.online !== r.online) chronik.add({ source: 'server', kind: 'minecraft', title: `${name}: ${r.online ? 'online' : 'offline'}`, detail: r.error || r.version || '', ref: key, icon: 'minecraft' });
        // Große Server schicken nur eine zufällige Auswahl an Namen – dann wären Kommen/Gehen geraten
        const full = (x) => x.names.length >= x.count;
        if (r.online && prev.online && full(prev) && full({ names: r.players.names, count: r.players.online })) {
          const before = new Set(prev.names), now = new Set(r.players.names);
          for (const n of now) if (!before.has(n)) chronik.add({ source: 'server', kind: 'minecraft', title: `${n} ist auf ${name}`, ref: key, icon: 'account-plus' });
          for (const n of before) if (!now.has(n)) chronik.add({ source: 'server', kind: 'minecraft', title: `${n} hat ${name} verlassen`, ref: key, icon: 'account-minus' });
        }
      }
      seen.set(key, { online: r.online, names: r.online ? r.players.names : [], count: r.online ? r.players.online : 0 });
    }
  };
  setTimeout(() => tick().catch(() => {}), 15000).unref();
  setInterval(() => tick().catch(() => {}), 60000).unref();
}

/** Für die KI: alle Minecraft-Server aus den Kacheln. */
export async function allServers() {
  const tiles = (layout().tabs || []).flatMap((t) => t.tiles || []).filter((t) => t.type === 'minecraft' && t.host);
  const uniq = [...new Map(tiles.map((t) => [`${t.host}:${t.port || 25565}`, t])).values()];
  return Promise.all(uniq.map(async (t) => {
    const r = await query(t.host, t.port);
    return { name: t.title || t.host, adresse: `${t.host}:${t.port || 25565}`, online: r.online, spieler: r.online ? `${r.players.online}/${r.players.max}` : null, namen: r.players?.names, version: r.version, motd: r.motd, fehler: r.error };
  }));
}
