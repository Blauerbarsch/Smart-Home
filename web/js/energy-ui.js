// Energie-Seite: Energiefluss (PV → Haus/Netz/Akku), Tageswerte, Verlauf, PV-Prognose.
import { S, h, icon, api, toast, ent, friendly, modal, field } from './core.js';
import { pickEntity } from './editor.js';
import { detectEnergy } from './autolayout.js';

const W = (v) => (v == null ? '–' : Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} kW` : `${Math.round(v)} W`);
const kWh = (v) => (v == null ? '–' : `${v.toLocaleString('de-DE', { maximumFractionDigits: 1 })} kWh`);
const pct = (v) => (v == null ? '–' : `${v} %`);

export function renderEnergy(view, actions) {
  const root = h('div', { class: 'energy' });
  view.append(root);
  actions.prepend(h('button', { class: 'btn icon', title: 'Sensoren wählen', onclick: () => setup().then(load) }, icon('tune-variant')));
  let timer, hist = null, fc = null;

  async function load() {
    let d;
    try { d = await api('/energy'); } catch (e) { return root.replaceChildren(h('div', { class: 'empty' }, e.message)); }
    if (!d.configured) return drawSetup(d);
    if (!hist || Date.now() - hist.t > 5 * 60e3) {
      hist = { t: Date.now(), ...(await api('/energy/history?hours=24').catch(() => ({ series: {} }))) };
      fc = await api('/energy/forecast').catch(() => null);
    }
    draw(d);
  }

  function drawSetup(d) {
    const found = detectEnergy();
    const n = Object.keys(found).length;
    root.replaceChildren(h('div', { class: 'card', style: { maxWidth: '720px' } },
      h('h3', {}, icon('home-lightning-bolt-outline'), 'Energie einrichten'),
      n ? h('div', { class: 'list', style: { margin: '6px 0 14px' } },
        h('div', { class: 'tile-sub', style: { whiteSpace: 'normal', marginBottom: '6px' } }, `${n} passende Sensoren gefunden:`),
        Object.entries(found).map(([k, id]) => h('div', { class: 'list-item' }, h('span', { class: 'grow' }, d.keys[k]), h('span', { class: 'val' }, friendly(ent(id), id)))),
        h('button', { class: 'btn primary', style: { marginTop: '10px' }, onclick: async () => {
          const r = await api('/settings', { method: 'PUT', body: { energy: found } }).catch((e) => toast(e.message, true));
          if (r) S.settings.energy = found;
          load();
        } }, icon('check'), 'Übernehmen')) : null,
      h('p', { class: 'note-text' }, 'Wähle die Sensoren aus Home Assistant: mindestens PV-Leistung oder Netz-Leistung. Hausverbrauch wird berechnet, wenn er fehlt. Mit den Tageszählern (kWh) gibt es Autarkie, Eigenverbrauch und Kosten.'),
      h('button', { class: 'btn primary', onclick: () => setup().then(load) }, icon('tune-variant'), 'Sensoren wählen'),
      Number(S.settings.pvKwp) > 0 ? null : h('p', { class: 'tile-sub', style: { marginTop: '12px', whiteSpace: 'normal' } }, 'Tipp: Unter Einstellungen → Wetter die Größe der PV-Anlage (kWp) eintragen – dann gibt es auch eine Ertragsprognose vom DWD.')));
  }

  // ----- Energiefluss als Schaubild: Linien in SVG, Knoten als HTML darüber -----
  function flow(d) {
    const pv = Math.max(0, d.pv || 0), grid = d.grid || 0, bat = d.battery || 0, house = d.house || 0;
    const hasBat = Boolean(d.entities.battery || d.entities.soc);
    const P = { pv: [50, 27], grid: [14, 66], house: [50, 66], bat: [86, 66] }; // Mittelpunkt der Ringe in Prozent der Fläche
    const line = (a, b, watts, cls) => {
      const on = Math.abs(watts) > 15;
      const dur = on ? Math.max(0.5, 3.6 - Math.log10(Math.abs(watts) + 1)) : 0;
      const [s0, s1] = watts >= 0 ? [P[a], P[b]] : [P[b], P[a]];
      return `<path class="flow ${cls} ${on ? 'on' : ''}" d="M${s0[0] * 5.2},${s0[1] * 3.8} L${s1[0] * 5.2},${s1[1] * 3.8}" style="animation-duration:${dur}s"/>`;
    };
    const toHouse = Math.max(0, pv - Math.max(0, -grid) - Math.max(0, bat));
    const svg = `<svg viewBox="0 0 520 380" preserveAspectRatio="none">
      ${line('pv', 'house', toHouse, 'pv')}
      ${line('pv', 'grid', Math.max(0, -grid), 'export')}
      ${line('grid', 'house', Math.max(0, grid), 'grid')}
      ${hasBat ? line('house', 'bat', bat, 'bat') : ''}
    </svg>`;
    const node = (key, ic, label, value, cls, sub) => h('div', { class: 'fnode ' + cls + (key === 'pv' ? ' top' : ''), style: { left: P[key][0] + '%', top: P[key][1] + '%' } },
      ...(() => { const r = [h('div', { class: 'ring' }, icon(ic), h('b', {}, value)), h('div', { class: 'lbl' }, label), sub ? h('div', { class: 'tile-sub' }, sub) : null]; return key === 'pv' ? [r[0], r[2], r[1]] : r; })());
    return h('div', { class: 'card flow-card' }, h('div', { class: 'flow-box', html: svg },
      node('pv', 'solar-power', 'Photovoltaik', W(pv), 'pv', d.today.pv != null ? `heute ${kWh(d.today.pv)}` : ''),
      node('grid', 'transmission-tower', grid >= 0 ? 'Netzbezug' : 'Einspeisung', W(Math.abs(grid)), grid >= 0 ? 'grid' : 'export', d.today.import != null ? `↓ ${kWh(d.today.import)}  ↑ ${kWh(d.today.export)}` : ''),
      node('house', 'home-lightning-bolt-outline', 'Haus', W(house), 'house', d.houseComputed ? 'berechnet' : ''),
      hasBat ? node('bat', bat >= 0 ? 'battery-charging' : 'battery-arrow-down', bat >= 0 ? 'Akku lädt' : 'Akku entlädt', W(Math.abs(bat)), 'bat', d.soc != null ? `${Math.round(d.soc)} %` : '') : null));
  }

  // ----- Tagesverlauf (Leistung) -----
  function chart() {
    const ser = hist?.series || {};
    const keys = ['pv', 'house', 'grid', 'battery'].filter((k) => ser[k]?.length);
    if (!keys.length) return h('div', { class: 'card' }, h('h3', {}, icon('chart-areaspline'), 'Letzte 24 Stunden'), h('div', { class: 'empty' }, hist?.error || 'Noch kein Verlauf'));
    const all = keys.flatMap((k) => ser[k].map((p) => p[1]));
    const lo = Math.min(0, ...all), hi = Math.max(100, ...all);
    const t0 = Math.min(...keys.map((k) => ser[k][0][0])), t1 = Date.now();
    const Wd = 760, Hd = 220, X = (t) => ((t - t0) / (t1 - t0)) * Wd, Y = (v) => 10 + (1 - (v - lo) / (hi - lo)) * (Hd - 30);
    const col = { pv: '#ffc53d', house: 'var(--accent)', grid: '#b07cff', battery: '#3ddc97' };
    const name = { pv: 'PV', house: 'Haus', grid: 'Netz', battery: 'Akku' };
    const paths = keys.map((k) => {
      const pts = ser[k].map(([t, v]) => `${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join(' L');
      const area = k === 'pv' ? `<path d="M${X(ser[k][0][0]).toFixed(1)},${Y(0)} L${pts} L${X(ser[k].at(-1)[0]).toFixed(1)},${Y(0)} Z" fill="${col[k]}" opacity=".14"/>` : '';
      return `${area}<path d="M${pts}" fill="none" stroke="${col[k]}" stroke-width="2"/>`;
    }).join('');
    const ticks = [];
    for (let t = Math.ceil(t0 / 10800e3) * 10800e3; t < t1; t += 10800e3) ticks.push(`<text x="${X(t)}" y="${Hd - 4}" text-anchor="middle">${String(new Date(t).getHours()).padStart(2, '0')}:00</text><line x1="${X(t)}" x2="${X(t)}" y1="6" y2="${Hd - 18}" class="grid"/>`);
    return h('div', { class: 'card' }, h('h3', {}, icon('chart-areaspline'), 'Letzte 24 Stunden', h('span', { class: 'spacer' }),
      ...keys.map((k) => h('span', { class: 'legend' }, h('i', { style: { background: col[k] } }), name[k]))),
    h('div', { class: 'wx-chart energy-chart', html: `<svg viewBox="0 0 ${Wd} ${Hd}" preserveAspectRatio="none">${ticks.join('')}<line x1="0" x2="${Wd}" y1="${Y(0)}" y2="${Y(0)}" class="zero"/>${paths}</svg>` }),
    h('div', { class: 'tile-sub' }, `Spitze ${W(hi)} · Netz negativ = Einspeisung`));
  }

  function stats(d) {
    const t = d.today;
    const box = (ic, k, v, sub, cls = '') => h('div', { class: 'card stat ' + cls }, h('div', { class: 'k' }, icon(ic), k), h('div', { class: 'v' }, v), sub ? h('div', { class: 'tile-sub' }, sub) : null);
    return h('div', { class: 'server-cards' },
      box('solar-power', 'PV heute', kWh(t.pv), fc?.days?.[0]?.kwh != null ? `Prognose ${kWh(fc.days[0].kwh)}` : null),
      box('home-lightning-bolt-outline', 'Verbrauch heute', kWh(t.use), t.cost != null ? `Netzstrom ≈ ${t.cost.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })}` : null),
      box('shield-sun-outline', 'Autarkie', pct(t.autarky), t.selfUse != null ? `Eigenverbrauch ${t.selfUse} %` : null),
      box('transmission-tower-export', 'Eingespeist', kWh(t.export), t.earned != null ? `≈ ${t.earned.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })} Vergütung` : null));
  }

  function forecastCard() {
    if (!fc?.days?.length) return null;
    const max = Math.max(1, ...fc.hours.map((x) => x.kwh || 0));
    const day = (iso) => { const d = new Date(iso + 'T12:00'); const diff = Math.round((d - new Date().setHours(12, 0, 0, 0)) / 864e5); return diff === 0 ? 'Heute' : diff === 1 ? 'Morgen' : d.toLocaleDateString('de-DE', { weekday: 'long' }); };
    const best = fc.hours.filter((x) => Date.parse(x.ts) > Date.now() && x.kwh).sort((a, b) => b.kwh - a.kwh).slice(0, 3).sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
    return h('div', { class: 'card' }, h('h3', {}, icon('weather-sunny'), 'PV-Prognose (DWD)'),
      h('div', { class: 'fc-days' }, fc.days.map((x) => h('div', {}, h('span', { class: 'tile-sub' }, day(x.date)), h('b', {}, kWh(x.kwh))))),
      h('div', { class: 'fc-bars' }, fc.hours.map((x) => h('div', { title: `${new Date(x.ts).getHours()}:00 – ${(x.kwh || 0).toFixed(2)} kWh`, style: { height: ((x.kwh || 0) / max) * 100 + '%' } }))),
      best.length ? h('div', { class: 'tile-sub', style: { marginTop: '8px', whiteSpace: 'normal' } }, icon('washing-machine'), ` Beste Zeit für Waschmaschine & Co.: ${best.map((x) => new Date(x.ts).getHours() + ' Uhr').join(', ')}`) : null);
  }

  // Wer zieht gerade Strom? Alle Leistungssensoren außer den Bilanz-Sensoren, sortiert.
  function consumers(d) {
    const skip = new Set(Object.values(d.entities || {}));
    const toW = (st) => { const v = Number(st.state); return /kW$/.test(st.attributes.unit_of_measurement || '') ? v * 1000 : v; };
    const list = [...S.states.values()].filter((st) => st.entity_id.startsWith('sensor.') && !skip.has(st.entity_id)
      && (st.attributes.device_class === 'power' || /^k?W$/.test(st.attributes.unit_of_measurement || '')) && Number.isFinite(Number(st.state))
      && !/pv|solar|photovolt|wechselrichter|inverter|netz|grid|bezug|einspeis|akku|batter|gesamt|total|haus/i.test(st.entity_id + (st.attributes.friendly_name || '')))
      .map((st) => ({ st, w: toW(st) })).filter((x) => x.w >= 1).sort((a, b) => b.w - a.w);
    if (!list.length) return h('div', { class: 'card' }, h('h3', {}, icon('power-plug-outline'), 'Verbraucher'),
      h('div', { class: 'tile-sub', style: { whiteSpace: 'normal' } }, 'Keine Leistungsmessung einzelner Geräte gefunden. Messsteckdosen (Shelly Plug, Tasmota …) erscheinen hier automatisch.'));
    const house = Math.max(d.house || 0, list.reduce((a, x) => a + x.w, 0));
    const known = list.reduce((a, x) => a + x.w, 0);
    const ic = (st) => st.attributes.icon?.replace('mdi:', '') || (/kühl|kuehl|fridge|gefrier/i.test(st.entity_id) ? 'fridge-outline' : /wasch/i.test(st.entity_id) ? 'washing-machine' : /trock/i.test(st.entity_id) ? 'tumble-dryer' : /server|nas|pc|rechner/i.test(st.entity_id) ? 'server' : /tv|fernseh/i.test(st.entity_id) ? 'television' : /spül|dish/i.test(st.entity_id) ? 'dishwasher' : 'power-plug-outline');
    return h('div', { class: 'card' }, h('h3', {}, icon('power-plug-outline'), 'Verbraucher jetzt', h('span', { class: 'spacer' }), h('span', { class: 'tile-sub' }, `${W(known)} von ${W(house)} zugeordnet`)),
      list.slice(0, 10).map(({ st, w }) => h('div', { class: 'cons-row', title: st.entity_id }, icon(ic(st)), h('span', { class: 'nm' }, friendly(st)), h('span', { class: 'w' }, W(w)),
        h('div', { class: 'bar' }, h('i', { style: { width: Math.max(2, (w / house) * 100) + '%' } })))),
      d.house && d.house - known > 20 ? h('div', { class: 'cons-row' }, icon('help-circle-outline'), h('span', { class: 'nm', style: { color: 'var(--muted)' } }, 'Rest / nicht gemessen'), h('span', { class: 'w' }, W(d.house - known)),
        h('div', { class: 'bar' }, h('i', { style: { width: ((d.house - known) / house) * 100 + '%', background: 'rgba(255,255,255,0.18)' } }))) : null);
  }

  function sensors(d) {
    return h('div', { class: 'card' }, h('h3', {}, icon('format-list-bulleted'), 'Sensoren'),
      h('div', { class: 'list' }, Object.entries(d.keys).filter(([k]) => d.entities[k]).map(([k, label]) => {
        const st = ent(d.entities[k]);
        return h('div', { class: 'list-item' }, h('span', { class: 'grow' }, label.replace(/ \(.*/, '')), h('span', { class: 'tile-sub' }, friendly(st, d.entities[k])), h('span', { class: 'val' }, st ? `${st.state} ${st.attributes.unit_of_measurement || ''}` : '–'));
      })));
  }

  function draw(d) {
    root.replaceChildren(stats(d), h('div', { class: 'server-cols' }, h('div', {}, flow(d), chart()), h('div', {}, consumers(d), forecastCard(), sensors(d))));
  }

  async function setup() {
    const d = await api('/energy');
    const cfg = Object.keys(S.settings.energy || {}).length ? { ...S.settings.energy } : detectEnergy();
    const rows = Object.entries(d.keys).map(([k, label]) => {
      const lbl = h('span', {}, cfg[k] ? friendly(ent(cfg[k]), cfg[k]) : 'nicht gewählt');
      return h('div', { class: 'list-item' }, h('span', { class: 'grow' }, label),
        h('button', { class: 'btn sm', onclick: async () => { const id = await pickEntity({ domains: ['sensor'] }); if (id) { cfg[k] = id; lbl.textContent = friendly(ent(id), id); } } }, icon('magnify'), lbl),
        h('button', { class: 'btn icon sm', title: 'Entfernen', onclick: () => { delete cfg[k]; lbl.textContent = 'nicht gewählt'; } }, icon('close')));
    });
    const price = h('input', { class: 'input', type: 'number', step: '0.1', value: S.settings.energyPrice || '', placeholder: 'z. B. 32' });
    const feed = h('input', { class: 'input', type: 'number', step: '0.1', value: S.settings.feedinPrice || '', placeholder: 'z. B. 8,1' });
    return new Promise((resolve) => {
      modal([icon('tune-variant'), 'Energie-Sensoren'], h('div', {}, h('div', { class: 'list' }, rows),
        h('div', { class: 'row', style: { marginTop: '12px' } }, field('Strompreis (ct/kWh)', price), field('Einspeisevergütung (ct/kWh)', feed))), {
        actions: (close) => [h('button', { class: 'btn primary', onclick: async () => {
          const r = await api('/settings', { method: 'PUT', body: { energy: cfg, energyPrice: Number(price.value) || 0, feedinPrice: Number(feed.value) || 0 } }).catch((e) => toast(e.message, true));
          if (r?.settings) S.settings = r.settings;
          hist = null;
          close();
        } }, icon('content-save'), 'Speichern')],
        wide: true, onClose: resolve,
      });
    });
  }

  load();
  timer = setInterval(load, 10000);
  return () => clearInterval(timer);
}

