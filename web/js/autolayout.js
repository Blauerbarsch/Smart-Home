// Automatische Einrichtung: baut aus dem, was Home Assistant, Unraid, Mesh und Kopf liefern,
// eine fertige Übersicht – so wie in der Demo. Erkennt außerdem die Energie-Sensoren.
import { S, api, uid, friendly, saveLayout, toast } from './core.js';

const all = () => [...S.states.values()].filter((s) => !['unavailable', 'unknown'].includes(s.state) || s.entity_id.startsWith('person.'));
const dom = (s) => s.entity_id.split('.')[0];
const txt = (s) => `${s.entity_id} ${friendly(s)}`.toLowerCase();
const dc = (s) => s.attributes.device_class;
const unit = (s) => s.attributes.unit_of_measurement || '';
// Kurze Kürzel (pv, bkw …) nur als ganzes Wort werten – sonst trifft „pv“ auch „pve“ oder „upvote“
const word = (s, ...keys) => { const t = txt(s).split(/[^a-z0-9äöüß]+/); return keys.some((k) => t.includes(k)); };
const PHONE = /sm_[a-z]\d|pixel|iphone|ipad|handy|phone|galaxy|oneplus|xiaomi|redmi/;

/** Energie-Sensoren nach Namen und Geräteklasse raten. */
export function detectEnergy() {
  const st = all().filter((s) => dom(s) === 'sensor');
  const power = st.filter((s) => dc(s) === 'power' || /^k?W$/.test(unit(s)));
  const energy = st.filter((s) => dc(s) === 'energy' || /^[kM]?Wh$/.test(unit(s)));
  const pick = (list, re, not) => list.find((s) => re.test(txt(s)) && !(not && not.test(txt(s))))?.entity_id;
  const today = /heute|today|daily|tag/;
  const out = {
    pv: power.find((s) => (word(s, 'pv', 'bkw', 'ahoy') || /solar|photovolt|wechselrichter|inverter|balkonkraftwerk|hoymiles|opendtu/.test(txt(s))) && !/prognos|forecast|heute|today/.test(txt(s)))?.entity_id,
    grid: power.find((s) => (word(s, 'netz', 'grid', 'sml') || /netzbezug|netz_?leistung|stromz(ä|ae)hler|hausanschluss|tibber|smart_?meter|power_?meter|hichi/.test(txt(s))) && !/einspeis|export|feed|netzteil|netzwerk/.test(txt(s)))?.entity_id,
    gridExport: pick(power, /einspeis|export|feed_?in/),
    battery: pick(power, /akku|batter|speicher|anker|zendure|ecoflow/, /ladestand|soc|level/),
    soc: st.find((s) => (dc(s) === 'battery' || /soc|ladestand|state_of_charge/.test(txt(s))) && /akku|batter|speicher|anker|zendure|ecoflow|soc/.test(txt(s)) && !PHONE.test(txt(s)) && !/mesh|node|sensor_?\d/.test(txt(s)) && unit(s) === '%')?.entity_id,
    pvToday: pick(energy.filter((s) => today.test(txt(s))), /pv|solar|photovolt|ertrag|yield|produc/),
    importToday: pick(energy.filter((s) => today.test(txt(s))), /bezug|import|netz|grid|consum|verbrauch/, /einspeis|export/),
    exportToday: pick(energy.filter((s) => today.test(txt(s))), /einspeis|export|feed/),
  };
  for (const k of Object.keys(out)) if (!out[k]) delete out[k];
  return out;
}

const tile = (type, w, h, extra = {}) => ({ id: uid(), type, w, h, ...extra });

/** Vorschlag für die Übersicht. */
export function suggestTiles() {
  const st = all();
  const T = [];
  const persons = st.filter((s) => dom(s) === 'person');
  const first = persons[0] ? friendly(persons[0]).split(' ')[0] : '';
  T.push(tile('greeting', 4, 1, { name: first }));
  T.push(tile('clock', 2, 1));

  // Lichter (doppelte Shelly-Schalter mit gleichem Namen weglassen)
  const lights = st.filter((s) => dom(s) === 'light' && !s.attributes.entity_id);
  const lightNames = new Set(lights.map((l) => friendly(l)));
  if (lights.length && lights.length <= 3) lights.forEach((l) => T.push(tile('entity', 1, 1, { entity: l.entity_id, title: friendly(l) })));
  for (const p of persons.slice(0, 3)) T.push(tile('entity', 1, 1, { entity: p.entity_id, title: friendly(p).split(' ')[0] }));
  const outside = st.find((s) => dom(s) === 'sensor' && dc(s) === 'temperature' && /au(ß|ss)en|outdoor|outside|garten|balkon|terrasse|wetter/.test(txt(s)))
    || st.find((s) => dom(s) === 'sensor' && dc(s) === 'temperature' && !S.entityAreas?.[s.entity_id] && /temperatur/.test(txt(s)) && !/cpu|gpu|disk|nvme|platte|chip|board|soc|battery|akku/.test(txt(s)));
  if (outside) T.push(tile('entity', 1, 1, { entity: outside.entity_id, title: /au(ß|ss)en/.test(txt(outside)) ? 'Außen' : friendly(outside) }));

  T.push(tile('weather', 2, 3));
  const music = st.filter((s) => dom(s) === 'media_player' && (s.attributes.media_title || /spotify|sonos|music|musik|echo|homepod|nest|speaker|lautsprecher/.test(txt(s))));
  if (music[0]) T.push(tile('media', 2, 2, { entity: music[0].entity_id, title: 'Musik' }));
  const alarmTime = st.find((s) => ['time', 'input_datetime', 'datetime'].includes(dom(s)) && /weck|alarm/.test(txt(s)));
  const phoneAlarm = st.find((s) => dom(s) === 'sensor' && /next_alarm/.test(s.entity_id));
  if (alarmTime || phoneAlarm) {
    const sw = st.find((s) => ['switch', 'input_boolean'].includes(dom(s)) && /weck|alarm/.test(txt(s)));
    const radio = st.find((s) => dom(s) === 'media_player' && /weck|alarm|radio/.test(txt(s)));
    T.push(tile('alarm', 2, 1, { title: 'Wecker', time: alarmTime?.entity_id || '', enable: sw?.entity_id || '', phone: phoneAlarm?.entity_id || '', radio: radio?.entity_id || '' }));
  }
  T.push(tile('radar', 2, 2, { km: 50 }));
  if (Object.keys(S.settings.energy || {}).length || Object.keys(detectEnergy()).length >= 2) T.push(tile('energy', 2, 1));
  if (S.settings.unraidUrl) T.push(tile('server', 2, 1));

  // Gruppen: viele Lichter, Schalter, Heizung, Rollos
  if (lights.length > 3) T.push(tile('entities', 2, 2, { title: 'Licht', entities: lights.slice(0, 8).map((l) => l.entity_id) }));
  const switches = st.filter((s) => dom(s) === 'switch' && !lightNames.has(friendly(s)) && !/weck|alarm|update|firmware|restart|reboot|led|button|child_lock|do_not_disturb/.test(txt(s)));
  const climate = st.filter((s) => dom(s) === 'climate');
  const covers = st.filter((s) => dom(s) === 'cover');
  const mix = [...switches.slice(0, 4), ...climate.slice(0, 2), ...covers.slice(0, 2)];
  if (mix.length) T.push(tile('entities', 2, 2, { title: 'Geräte', entities: mix.map((s) => s.entity_id) }));

  const phone = st.find((s) => dom(s) === 'sensor' && dc(s) === 'battery' && PHONE.test(txt(s)));
  if (phone) T.push(tile('entity', 1, 1, { entity: phone.entity_id, title: 'Handy' }));
  const net = st.find((s) => dom(s) === 'sensor' && /download|downstream|empfang/.test(txt(s)) && /bit\/s|B\/s|bps/i.test(unit(s)));
  if (net) T.push(tile('entity', 1, 1, { entity: net.entity_id, title: 'Internet ↓' }));
  if (S.settings.kopfUrl) T.push(tile('kopf', 2, 2));
  T.push(tile('chronik', 2, 2));
  if (S.mesh?.configured || S.mesh?.nodes?.size) T.push(tile('meshlist', 2, 2));
  // Bestehende Spezial-Kacheln (Minecraft, Müll …) aus der alten Übersicht übernehmen
  return T;
}

const DEFAULT_IDS = ['t-clock', 't-note', 't-kopf', 't-mesh'];
export const isDefaultLayout = (tab) => tab.tiles.length <= 4 && tab.tiles.every((t) => DEFAULT_IDS.includes(t.id));

/** Übersicht neu aufbauen. keep: eigene Spezial-Kacheln behalten. */
/** Gibt die vorherigen Kacheln zurück (für „Rückgängig“). */
export async function applyAuto(tab, { keep = true } = {}) {
  const tiles = suggestTiles();
  if (keep) {
    const special = tab.tiles.filter((t) => ['minecraft', 'calendar', 'iframe', 'app', 'json', 'printer', 'plc', 'project', 'site', 'github', 'esphome', 'service', 'resource', 'meshnode', 'note'].includes(t.type) && t.id !== 't-note');
    tiles.splice(tiles.findIndex((t) => t.type === 'chronik'), 0, ...special);
  }
  const before = tab.tiles;
  tab.tiles = tiles;
  saveLayout();
  if (!Object.keys(S.settings.energy || {}).length) {
    const e = detectEnergy();
    // Geraten, nicht gewusst: die Energie-Seite bittet einmal ums Gegenprüfen (energyAuto)
    if (e.pv || e.grid) { S.settings.energy = e; S.settings.energyAuto = true; api('/settings', { method: 'PUT', body: { energy: e, energyAuto: true } }).catch(() => {}); }
  }
  return before;
}

/** Beim ersten Start: Standard-Übersicht automatisch ersetzen, sobald Home Assistant Daten liefert. */
export async function autoSetupOnce(tab) {
  if (!tab || S.settings.autoSetupDone || !isDefaultLayout(tab) || S.states.size < 5) return false;
  await applyAuto(tab, { keep: false });
  S.settings.autoSetupDone = true;
  api('/settings', { method: 'PUT', body: { autoSetupDone: true } }).catch(() => {});
  toast('Übersicht automatisch eingerichtet – mit ✎ kannst du alles anpassen');
  return true;
}
