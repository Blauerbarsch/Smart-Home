// Musik (Media-Player mit Cover), Wecker und Minecraft – Kacheln.
import { S, h, icon, api, ent, friendly, callService, stateText, toast } from './core.js';

const head = (ic, name, sub, extra) =>
  h('div', { class: 'tile-head' }, h('div', { class: 'tile-icon' }, icon(ic)),
    h('div', { style: { minWidth: 0, flex: 1 } }, h('div', { class: 'tile-name' }, name), sub !== undefined ? h('div', { class: 'tile-sub' }, sub) : null), extra || null);
const mmss = (s) => (Number.isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '–:––');
const stop = (fn) => (e) => { e.stopPropagation(); fn(e); };

/** Aktuelle Wiedergabeposition aus media_position + Zeitpunkt. */
function position(a, playing) {
  if (!Number.isFinite(a.media_position)) return null;
  const since = playing && a.media_position_updated_at ? (Date.now() - Date.parse(a.media_position_updated_at)) / 1000 : 0;
  return Math.min(a.media_duration || Infinity, a.media_position + Math.max(0, since));
}

export const MEDIA_TILES = {
  media: {
    label: 'Musik / Lautsprecher', icon: 'music-circle-outline', desc: 'Spotify, Sonos, Chromecast & Co. mit Cover, Fortschritt, Lautstärke und Quelle',
    defaults: { w: 2, h: 2 },
    fields: [{ key: 'entity', label: 'Media-Player', kind: 'entity', domains: ['media_player'] }, { key: 'title', label: 'Titel', kind: 'text' }],
    deps: (t) => [t.entity],
    render(tile, el) {
      const st = ent(tile.entity);
      el.classList.add('media-tile');
      if (!st) return el.append(head('music-circle-outline', tile.title || 'Musik', 'Bearbeiten → Media-Player wählen'));
      const a = st.attributes;
      const playing = st.state === 'playing';
      const off = ['off', 'unavailable', 'standby', 'unknown'].includes(st.state);
      const svc = (s, data = {}) => callService('media_player', s, { entity_id: st.entity_id, ...data });
      if (a.entity_picture && !off) {
        el.append(h('div', { class: 'media-bg', style: { backgroundImage: `url("/api/ha/picture/${encodeURIComponent(st.entity_id)}?v=${encodeURIComponent(a.media_content_id || a.media_title || '')}")` } }));
      }
      const big = tile.h >= 2;
      const title = a.media_title || (off ? 'Aus' : stateText(st));
      const artist = [a.media_artist, a.media_album_name].filter(Boolean).join(' · ') || a.app_name || '';
      const cover = a.entity_picture && !off
        ? h('img', { class: 'media-cover', alt: '', src: `/api/ha/picture/${encodeURIComponent(st.entity_id)}?v=${encodeURIComponent(a.media_content_id || a.media_title || '')}`, onerror: (e) => e.target.replaceWith(h('div', { class: 'media-cover ph' }, icon('music'))) })
        : h('div', { class: 'media-cover ph' }, icon(off ? 'speaker-off' : 'music'));
      const bar = h('div', { class: 'media-bar' }, h('div'));
      const tm = h('div', { class: 'media-time' }, h('span'), h('span'));
      const tick = () => {
        if (!el.isConnected) return clearInterval(iv);
        const p = position(a, playing);
        const d = a.media_duration;
        bar.firstChild.style.width = p != null && d ? (p / d) * 100 + '%' : '0';
        tm.firstChild.textContent = mmss(p);
        tm.lastChild.textContent = mmss(d);
      };
      const iv = setInterval(tick, 1000);
      // Spulen durch Tippen auf den Balken
      bar.addEventListener('click', stop((e) => {
        if (!a.media_duration) return;
        const r = bar.getBoundingClientRect();
        svc('media_seek', { seek_position: Math.round(((e.clientX - r.left) / r.width) * a.media_duration) });
      }));
      const ctrl = h('div', { class: 'media-ctrl' },
        h('button', { title: 'Zurück', onclick: stop(() => svc('media_previous_track')) }, icon('skip-previous')),
        h('button', { class: 'pp', title: playing ? 'Pause' : 'Abspielen', onclick: stop(() => svc(off ? 'turn_on' : 'media_play_pause')) }, icon(off ? 'power' : playing ? 'pause' : 'play')),
        h('button', { title: 'Weiter', onclick: stop(() => svc('media_next_track')) }, icon('skip-next')));
      const vol = Number.isFinite(a.volume_level)
        ? h('div', { class: 'media-vol' }, h('button', { title: 'Stumm', onclick: stop(() => svc('volume_mute', { is_volume_muted: !a.is_volume_muted })) }, icon(a.is_volume_muted ? 'volume-off' : 'volume-high')),
          h('input', { type: 'range', min: 0, max: 100, value: Math.round(a.volume_level * 100), class: 'slider', onclick: (e) => e.stopPropagation(),
            onchange: (e) => svc('volume_set', { volume_level: e.target.value / 100 }) }))
        : null;
      const source = a.source_list?.length && tile.w >= 2
        ? h('select', { class: 'input media-src', onclick: (e) => { e.stopPropagation(); try { e.target.showPicker(); } catch {} }, onchange: (e) => svc('select_source', { source: e.target.value }) },
          !a.source ? h('option', { value: '' }, 'Quelle …') : null, a.source_list.map((x) => h('option', { value: x, selected: x === a.source }, x)))
        : null;
      el.append(h('div', { class: 'media-main' + (big ? '' : ' small') },
        h('div', { class: 'media-top' }, cover,
          h('div', { class: 'media-info' },
            h('div', { class: 'tile-sub' }, icon('speaker'), ' ', tile.title || friendly(st)),
            h('div', { class: 'media-title' }, title),
            h('div', { class: 'tile-sub media-artist' }, artist))),
        !off && big ? h('div', {}, bar, tm) : null,
        h('div', { class: 'media-row' }, ctrl, big ? vol : null),
        big && !off ? source : null));
      tick();
    },
  },

  alarm: {
    label: 'Wecker', icon: 'alarm', desc: 'Weckzeit eines ESPHome-Weckers (oder input_datetime) einstellen, an/aus, dazu der nächste Handy-Wecker',
    defaults: { w: 2, h: 1 },
    fields: [{ key: 'title', label: 'Titel', kind: 'text' },
      { key: 'time', label: 'Weckzeit (time / input_datetime / datetime)', kind: 'entity', domains: ['time', 'input_datetime', 'datetime', 'text', 'input_text'] },
      { key: 'enable', label: 'Wecker an/aus (Schalter)', kind: 'entity', domains: ['switch', 'input_boolean'] },
      { key: 'phone', label: 'Nächster Handy-Wecker (optional)', kind: 'entity', domains: ['sensor'] },
      { key: 'radio', label: 'Radio/Lautsprecher (optional)', kind: 'entity', domains: ['media_player'] }],
    deps: (t) => [t.time, t.enable, t.phone, t.radio].filter(Boolean),
    render(tile, el) {
      const t = ent(tile.time), sw = ent(tile.enable), ph = ent(tile.phone), radio = ent(tile.radio);
      const on = sw ? sw.state === 'on' : true;
      el.classList.toggle('on', Boolean(t) && on);
      const raw = t ? (t.attributes.has_date === false || t.entity_id.startsWith('time.') ? t.state : t.state.split(/[ T]/)[1] || t.state) : '';
      const hhmm = /^\d{1,2}:\d{2}/.test(raw) ? raw.slice(0, 5) : '';
      const set = async (v) => {
        const d = t.entity_id.split('.')[0];
        if (d === 'time') await callService('time', 'set_value', { entity_id: t.entity_id, time: v + ':00' });
        else if (d === 'input_datetime') await callService('input_datetime', 'set_datetime', { entity_id: t.entity_id, time: v + ':00' });
        else if (d === 'datetime') {
          const day = new Date(); const [H, M] = v.split(':').map(Number);
          day.setHours(H, M, 0, 0); if (day < new Date()) day.setDate(day.getDate() + 1);
          await callService('datetime', 'set_value', { entity_id: t.entity_id, datetime: day.toISOString() });
        } else await callService(d, 'set_value', { entity_id: t.entity_id, value: v });
        toast(`Wecker auf ${v} gestellt`);
      };
      const nextD = ph && !['unavailable', 'unknown', ''].includes(ph.state) ? new Date(ph.state) : null;
      const next = nextD && !Number.isNaN(nextD.getTime()) ? nextD : null;
      const nextText = next?.toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
      const until = hhmm && on ? (() => {
        const [H, M] = hhmm.split(':').map(Number);
        const d = new Date(); d.setHours(H, M, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1);
        const m = Math.round((d - Date.now()) / 60000);
        return `in ${Math.floor(m / 60)} h ${m % 60} min`;
      })() : '';
      // Nur der Handy-Wecker bekannt: dessen Zeit groß zeigen
      if (!t && next) return el.append(head('alarm', tile.title || 'Wecker', 'Handy-Wecker'), h('div', { class: 'alarm-row' }, h('span', { class: 'alarm-time', style: { width: 'auto' } }, next.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })), h('span', { class: 'alarm-phone' }, icon('cellphone'), next.toLocaleDateString('de-DE', { weekday: 'long' }))));
      el.append(head('alarm', tile.title || 'Wecker', !t ? 'Bearbeiten → Weckzeit wählen' : on ? until || 'an' : 'aus',
        sw ? h('button', { class: 'toggle' + (on ? ' on' : ''), title: on ? 'Wecker aus' : 'Wecker an', onclick: stop(() => callService(sw.entity_id.split('.')[0], 'toggle', { entity_id: sw.entity_id })) }) : null),
        t ? h('div', { class: 'alarm-row' },
          h('input', { type: 'time', class: 'alarm-time', value: hhmm, onclick: (e) => { e.stopPropagation(); try { e.target.showPicker(); } catch {} }, onchange: (e) => e.target.value && set(e.target.value) }),
          radio ? h('button', { class: 'btn sm', title: 'Radio jetzt an/aus', onclick: stop(() => callService('media_player', 'media_play_pause', { entity_id: radio.entity_id })) }, icon(radio.state === 'playing' ? 'pause' : 'radio')) : null,
          next && tile.h < 2 ? h('span', { class: 'alarm-phone', title: 'Nächster Handy-Wecker' }, icon('cellphone'), nextText) : null) : null,
        next && tile.h >= 2 ? h('div', { class: 'tile-sub', style: { marginTop: '6px' } }, icon('cellphone'), ` Handy-Wecker: ${nextText}`) : null);
    },
  },

  minecraft: {
    label: 'Minecraft-Server', icon: 'minecraft', desc: 'Online?, Spieler mit Namen, Version, Beschreibung und Ping – wie im Mehrspieler-Menü',
    defaults: { w: 2, h: 2, port: 25565 },
    fields: [{ key: 'title', label: 'Titel', kind: 'text' }, { key: 'host', label: 'Adresse (IP oder Name)', kind: 'text', hint: 'z. B. die IP der Linux-VM' },
      { key: 'port', label: 'Port', kind: 'number' }, { key: 'vm', label: 'Unraid-VM/Container zum Starten (optional)', kind: 'text', hint: 'Name wie in Unraid, z. B. Linux' }],
    render(tile, el) {
      el.classList.add('mc-tile');
      const body = h('div', { class: 'mc-body' }, h('div', { class: 'empty' }, 'Frage Server …'));
      el.append(body);
      if (!tile.host) return body.replaceChildren(head('minecraft', tile.title || 'Minecraft', 'Bearbeiten → Adresse eintragen'));
      const draw = (r) => {
        el.classList.toggle('on', r.online);
        const kids = [head('minecraft', tile.title || 'Minecraft', r.online ? `${r.version || 'online'}${r.ms != null ? ` · ${r.ms} ms` : ''}` : r.error || 'offline',
          r.favicon ? h('img', { class: 'mc-fav', src: r.favicon, alt: '' }) : h('span', { class: 'chip ' + (r.online ? 'ok' : 'bad') }, h('span', { class: 'dot' }), r.online ? 'online' : 'offline'))];
        if (r.online) {
          kids.push(h('div', { class: 'mc-players' }, h('b', {}, String(r.players.online)), h('span', {}, ` / ${r.players.max} Spieler`)));
          if (tile.h >= 2 && r.motd) kids.push(h('div', { class: 'mc-motd' }, r.motd));
          if (tile.h >= 2) kids.push(h('div', { class: 'mc-names' }, r.players.names.length ? r.players.names.map((n) => h('span', { class: 'pchip' }, h('img', { src: `https://mc-heads.net/avatar/${encodeURIComponent(n)}/16`, alt: '', onerror: (e) => e.target.replaceWith(h('span', { class: 'mc-ava', style: { background: `hsl(${[...n].reduce((a, c) => a + c.charCodeAt(0), 0) * 47 % 360} 45% 40%)` } }, n[0].toUpperCase())) }), n)) : h('span', { class: 'tile-sub' }, r.players.online ? 'Namen werden vom Server nicht verraten' : 'Gerade niemand online')));
        } else if (tile.vm && (S.unraid?.vms?.some((v) => v.name === tile.vm) || S.unraid?.containers?.some((c) => c.name === tile.vm))) {
          kids.push(h('button', { class: 'btn sm', style: { marginTop: '10px' }, onclick: stop(async () => {
            const vm = S.unraid.vms.find((v) => v.name === tile.vm);
            const c = S.unraid.containers.find((x) => x.name === tile.vm);
            await api(vm ? `/unraid/vm/${encodeURIComponent(vm.id)}/start` : `/unraid/container/${encodeURIComponent(c.id)}/start`, { body: {} }).then(() => toast(`${tile.vm} wird gestartet`), (e) => toast(e.message, true));
          }) }, icon('play'), `${tile.vm} starten`));
        }
        body.replaceChildren(...kids);
      };
      const load = () => api(`/minecraft?host=${encodeURIComponent(tile.host)}&port=${tile.port || 25565}`).then(draw).catch((e) => draw({ online: false, error: e.message }));
      load();
      const iv = setInterval(() => (el.isConnected ? load() : clearInterval(iv)), 30000);
    },
  },
};
