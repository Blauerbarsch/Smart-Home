// Begrüßung (Tageszusammenfassung) und Energie-Kachel.
import { S, h, icon, api, ent, friendly, callService } from './core.js';
import { loadWeather, wxIcon } from './weather-ui.js';

const stop = (fn) => (e) => { e.stopPropagation(); fn(e); };
const all = () => [...S.states.values()];
const dom = (st) => st.entity_id.split('.')[0];
const W = (w) => (w == null ? '–' : Math.abs(w) >= 1000 ? `${(w / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} kW` : `${Math.round(w)} W`);
const tabOf = (type) => S.tabs.find((t) => t.type === type);

/** Eingeschaltete Lichter – Shelly legt oft light.x und switch.x mit gleichem Namen an, die zählen einmal. */
export function lightsOn() {
  const seen = new Set();
  return all().filter((s) => dom(s) === 'light' && s.state === 'on' && !s.attributes.entity_id /* keine Gruppen */)
    .filter((s) => { const n = friendly(s); if (seen.has(n)) return false; seen.add(n); return true; });
}
const openings = () => all().filter((s) => dom(s) === 'binary_sensor' && ['door', 'window', 'garage_door', 'opening'].includes(s.attributes.device_class) && s.state === 'on');
const persons = () => all().filter((s) => dom(s) === 'person');
const playing = () => all().filter((s) => dom(s) === 'media_player' && s.state === 'playing' && s.attributes.media_title);
function nextAlarm() {
  const ph = all().find((s) => /next_alarm/.test(s.entity_id) && !['unknown', 'unavailable', ''].includes(s.state));
  const own = all().find((s) => dom(s) === 'time' && /weck|alarm/i.test(s.entity_id + friendly(s)));
  if (own) {
    const sw = all().find((s) => ['switch', 'input_boolean'].includes(dom(s)) && /weck|alarm/i.test(s.entity_id + friendly(s)));
    if (!sw || sw.state === 'on') return own.state.slice(0, 5);
  }
  if (ph) { const d = new Date(ph.state); if (d - Date.now() < 24 * 3600e3 && d > Date.now()) return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }
  return null;
}
function serverChip() {
  const u = S.unraid; if (!u || u.error) return null;
  const disks = u.array?.disks || [];
  const hot = disks.filter((d) => d.temp >= 50);
  const full = disks.filter((d) => d.total && d.used / d.total >= 0.95);
  const stopped = (u.containers || []).filter((c) => c.autoStart && !/RUNNING/i.test(c.state));
  if (hot.length) return ['bad', 'thermometer-alert', `${hot[0].name} ${hot[0].temp} °C`];
  if (full.length) return ['warn', 'harddisk', `${full[0].name} fast voll`];
  if (stopped.length) return ['warn', 'docker', `${stopped[0].name} gestoppt`];
  return ['ok', 'server', 'Server ok'];
}
function greeting() {
  const hr = new Date().getHours();
  return hr < 5 ? 'Gute Nacht' : hr < 11 ? 'Guten Morgen' : hr < 17 ? 'Guten Tag' : hr < 22 ? 'Guten Abend' : 'Gute Nacht';
}

export const HOME_TILES = {
  greeting: {
    label: 'Begrüßung', icon: 'hand-wave-outline', desc: 'Guten Morgen/Abend mit Tageszusammenfassung: Lichter an, Wetter, Wecker, offene Türen, Server, Musik',
    defaults: { w: 4, h: 1 },
    fields: [{ key: 'name', label: 'Name', kind: 'text', hint: 'z. B. dein Vorname' }, { key: 'site', label: 'Wetter-Standort', kind: 'site' }],
    deps: () => [...all().filter((s) => ['light', 'person', 'media_player', 'binary_sensor', 'time'].includes(dom(s)) || /weck|alarm/i.test(s.entity_id)).map((s) => s.entity_id), 'unraid', 'alerts'],
    render(tile, el) {
      el.classList.add('greet');
      const home = persons().filter((p) => p.state === 'home').length, total = persons().length;
      const date = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
      el.append(h('div', { class: 'greet-title' }, `${greeting()}${tile.name ? `, ${tile.name}` : ''}`,
        h('small', {}, [date, total ? `${home} von ${total} zu Hause` : null].filter(Boolean).join(' · '))));
      const chips = h('div', { class: 'greet-chips' });
      const lights = lightsOn();
      chips.append(lights.length
        ? h('button', { class: 'greet-chip', title: 'Alle ausschalten', onclick: stop(() => callService('light', 'turn_off', { entity_id: lights.map((l) => l.entity_id) })) }, icon('lightbulb-on-outline'), `${lights.length} ${lights.length === 1 ? 'Licht' : 'Lichter'} an`, icon('power'))
        : h('span', { class: 'greet-chip' }, icon('lightbulb-off-outline'), 'Alle Lichter aus'));
      const wx = h('span', { class: 'greet-chip', style: { display: 'none' } });
      chips.append(wx);
      loadWeather(tile.site || '').then((o) => {
        if (!o?.current) return;
        const rain = o.nowcast?.text && !/Kein Regen/.test(o.nowcast.text) ? ` · ${o.nowcast.text}` : '';
        wx.replaceChildren(icon(wxIcon(o.current.icon)), `${Math.round(o.current.temp)} °C${rain}`);
        wx.style.display = '';
        if (o.warnings?.list?.length) chips.append(h('span', { class: 'greet-chip bad' }, icon('alert'), o.warnings.list[0].label || o.warnings.list[0].headline || 'Wetterwarnung'));
      }).catch(() => {});
      const al = nextAlarm(); if (al) chips.append(h('span', { class: 'greet-chip' }, icon('alarm'), `Wecker ${al}`));
      for (const o of openings().slice(0, 2)) chips.append(h('span', { class: 'greet-chip warn' }, icon('door-open'), `${friendly(o)} offen`));
      const pl = playing()[0]; if (pl) chips.append(h('span', { class: 'greet-chip' }, icon('music'), pl.attributes.media_title));
      const sv = serverChip(); if (sv) chips.append(h('a', { class: 'greet-chip ' + sv[0], href: '#' + (tabOf('server')?.id || 'server'), onclick: (e) => e.stopPropagation() }, icon(sv[1]), sv[2]));
      if (S.activeAlerts?.length) chips.append(h('span', { class: 'greet-chip bad' }, icon('bell-alert'), `${S.activeAlerts.length} Alarm${S.activeAlerts.length > 1 ? 'e' : ''}`));
      el.append(chips);
    },
  },

  energy: {
    label: 'Energie', icon: 'home-lightning-bolt-outline', desc: 'PV, Hausverbrauch, Netz und Akku live – tippen öffnet die Energie-Seite',
    defaults: { w: 2, h: 1 },
    fields: [{ key: 'title', label: 'Titel', kind: 'text' }],
    render(tile, el) {
      el.classList.add('clickable', 'en-tile');
      el.addEventListener('click', () => { if (!S.editing) location.hash = '#' + (tabOf('energy')?.id || 'energie'); });
      const body = h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } }, h('div', { class: 'tile-sub' }, 'Lade …'));
      el.append(body);
      const draw = (d) => {
        if (!d.configured) return body.replaceChildren(h('div', { class: 'tile-head' }, h('div', { class: 'tile-icon' }, icon('home-lightning-bolt-outline')), h('div', {}, h('div', { class: 'tile-name' }, tile.title || 'Energie'), h('div', { class: 'tile-sub' }, 'Sensoren auf der Energie-Seite wählen'))));
        const pv = Math.max(0, d.pv || 0), house = Math.max(1, d.house || 0), grid = d.grid || 0, bat = d.battery || 0;
        el.classList.toggle('on', pv > 50);
        el.style.setProperty('--tc-rgb', '255, 197, 61');
        const fromGrid = Math.max(0, grid), fromBat = Math.max(0, -bat), fromPv = Math.max(0, house - fromGrid - fromBat);
        const pct = (v) => `${Math.min(100, (v / house) * 100)}%`;
        body.replaceChildren(
          h('div', { class: 'tile-head' }, h('div', { class: 'tile-icon' }, icon(pv > 50 ? 'solar-power' : 'home-lightning-bolt-outline')),
            h('div', { style: { minWidth: 0, flex: 1 } }, h('div', { class: 'tile-name' }, tile.title || 'Energie'),
              h('div', { class: 'tile-sub' }, [d.today?.autarky != null ? `Autarkie heute ${d.today.autarky} %` : null, d.soc != null ? `Akku ${Math.round(d.soc)} %` : null].filter(Boolean).join(' · ') || ' '))),
          tile.h >= 2 || tile.w >= 3 ? h('div', { class: 'en-row' },
            h('div', {}, h('b', { style: { color: '#ffc53d' } }, W(pv)), h('span', {}, 'PV')),
            h('div', {}, h('b', {}, W(house)), h('span', {}, 'Haus')),
            h('div', {}, h('b', { style: { color: grid < 0 ? '#3ddc97' : '#b07cff' } }, W(Math.abs(grid))), h('span', {}, grid < 0 ? 'Einspeisung' : 'Netz'))) : h('div', { class: 'tile-sub', style: { marginTop: 'auto' } }, `${W(pv)} PV · ${W(house)} Haus · ${grid < 0 ? '↑' : '↓'} ${W(Math.abs(grid))}`),
          h('div', { class: 'en-bar', title: 'Woher der Strom fürs Haus gerade kommt' },
            h('i', { style: { width: pct(fromPv), background: '#ffc53d' } }), h('i', { style: { width: pct(fromBat), background: '#3ddc97' } }), h('i', { style: { width: pct(fromGrid), background: '#b07cff' } })));
      };
      const load = () => api('/energy').then(draw).catch(() => {});
      load();
      const iv = setInterval(() => (el.isConnected ? load() : clearInterval(iv)), 10000);
    },
  },
};
