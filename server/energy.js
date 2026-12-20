// Energie: PV, Netz, Akku, Hausverbrauch aus Home-Assistant-Sensoren – jetzt, heute, Verlauf, Prognose.
// Welche Sensoren gemeint sind, steht in den Einstellungen (energy.*); fehlt etwas, wird es soweit möglich berechnet.
import { settings } from './store.js';
import { ha } from './ha.js';
import * as weather from './weather.js';

export const KEYS = {
  pv: 'PV-Leistung (W)',
  grid: 'Netz-Leistung (W, + Bezug / − Einspeisung)',
  gridExport: 'Einspeise-Leistung (W, falls getrennt)',
  house: 'Hausverbrauch (W, sonst berechnet)',
  battery: 'Akku-Leistung (W, + Laden / − Entladen)',
  soc: 'Akku-Ladestand (%)',
  pvToday: 'PV-Ertrag heute (kWh)',
  importToday: 'Netzbezug heute (kWh)',
  exportToday: 'Einspeisung heute (kWh)',
};

const num = (id) => {
  if (!id) return null;
  const s = ha.states.get(id);
  if (!s) return null;
  const v = Number(s.state);
  if (!Number.isFinite(v)) return null;
  const u = s.attributes?.unit_of_measurement || '';
  // Einheiten vereinheitlichen: W und kWh
  if (/^kW$/i.test(u)) return v * 1000;
  if (/^MW$/i.test(u)) return v * 1e6;
  if (/^Wh$/i.test(u)) return v / 1000;
  if (/^MWh$/i.test(u)) return v * 1000;
  return v;
};

export function config() {
  return { ...(settings().energy || {}) };
}

/** Momentanwerte + Tageswerte + Kennzahlen. */
export function now() {
  const c = config();
  const pv = num(c.pv);
  let grid = num(c.grid);
  const exp = num(c.gridExport);
  if (grid == null && exp != null) grid = -exp;
  else if (grid != null && exp != null && grid >= 0) grid -= exp;
  const battery = num(c.battery);
  let house = num(c.house);
  const computed = house == null && (pv != null || grid != null);
  if (computed) house = (pv || 0) + (grid || 0) - (battery || 0);
  const pvToday = num(c.pvToday), imp = num(c.importToday), ex = num(c.exportToday);
  const useToday = pvToday != null && imp != null ? pvToday + imp - (ex || 0) : null;
  const s = settings();
  return {
    configured: Boolean(c.pv || c.grid || c.house),
    pv, grid, battery, house: house != null ? Math.max(0, house) : null, houseComputed: computed,
    soc: num(c.soc),
    today: {
      pv: pvToday, import: imp, export: ex, use: useToday,
      // Autarkie: Anteil des Verbrauchs, der nicht aus dem Netz kam
      autarky: useToday ? Math.max(0, Math.min(100, Math.round((1 - (imp || 0) / useToday) * 100))) : null,
      // Eigenverbrauch: Anteil des PV-Stroms, der im Haus blieb
      selfUse: pvToday ? Math.max(0, Math.min(100, Math.round((1 - (ex || 0) / pvToday) * 100))) : null,
      cost: imp != null && s.energyPrice ? Math.round(imp * s.energyPrice) / 100 : null,
      earned: ex != null && s.feedinPrice ? Math.round(ex * s.feedinPrice) / 100 : null,
    },
    entities: c,
  };
}

/** Verlauf der Leistungssensoren (für das Tagesdiagramm), auf 15-Minuten-Raster gemittelt. */
export async function history(hours = 24) {
  const c = config();
  const ids = ['pv', 'grid', 'house', 'battery', 'soc'].filter((k) => c[k]).map((k) => [k, c[k]]);
  if (!ids.length) return { series: {} };
  const start = new Date(Date.now() - hours * 3600e3).toISOString();
  const r = await ha.rest(`/api/history/period/${start}?filter_entity_id=${encodeURIComponent(ids.map((x) => x[1]).join(','))}&minimal_response&no_attributes`);
  const data = r.ok ? await r.json() : [];
  const series = {};
  const step = 15 * 60e3;
  const t0 = Math.floor(Date.parse(start) / step) * step;
  for (const [key, id] of ids) {
    const rows = data.find((list) => list[0]?.entity_id === id) || [];
    const unit = ha.states.get(id)?.attributes?.unit_of_measurement || '';
    const f = /^kW$/i.test(unit) ? 1000 : 1;
    const buckets = new Map();
    let last = null;
    const pts = rows.map((x) => [Date.parse(x.last_changed), Number(x.state) * f]).filter((p) => Number.isFinite(p[1]));
    let i = 0;
    for (let t = t0; t <= Date.now(); t += step) {
      const vals = [];
      while (i < pts.length && pts[i][0] < t + step) { vals.push(pts[i][1]); last = pts[i][1]; i++; }
      if (!vals.length && last != null) vals.push(last);
      if (vals.length) buckets.set(t, vals.reduce((a, b) => a + b, 0) / vals.length);
    }
    series[key] = [...buckets.entries()];
  }
  // Hausverbrauch ohne eigenen Sensor: wie bei den Momentanwerten aus PV + Netz − Akku
  if (!series.house && (series.pv || series.grid)) {
    const at = (k) => new Map(series[k] || []);
    const pv = at('pv'), grid = at('grid'), bat = at('battery');
    const ts = [...new Set([...pv.keys(), ...grid.keys()])].sort((a, b) => a - b);
    series.house = ts.map((t) => [t, Math.max(0, (pv.get(t) || 0) + (grid.get(t) || 0) - (bat.get(t) || 0))]);
  }
  return { series, step };
}

/** PV-Prognose aus der DWD-Sonnenstrahlung (Wetter-Modul) – heute/morgen und stündlich. */
export async function forecast() {
  try {
    const site = weather.siteFor('');
    if (!site || !(Number(settings().pvKwp) > 0)) return null;
    const fc = await weather.forecast(site);
    return { days: fc.daily.slice(0, 3).map((d) => ({ date: d.date, kwh: d.pv })), hours: fc.hourly.slice(0, 36).map((h) => ({ ts: h.ts, kwh: h.pv })) };
  } catch {
    return null;
  }
}

/** Kurzfassung für die KI. */
export async function summary() {
  const n = now();
  if (!n.configured) return { hinweis: 'Energie-Sensoren sind noch nicht eingerichtet (Einstellungen → Energie).' };
  const fc = await forecast();
  return {
    jetzt_watt: { pv: n.pv, netz: n.grid, haus: n.house, akku: n.battery },
    akku_prozent: n.soc,
    heute_kwh: n.today,
    pv_prognose_kwh: fc?.days,
  };
}
