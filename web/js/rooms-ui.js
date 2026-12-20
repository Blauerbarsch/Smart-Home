// Räume: jeder Bereich aus Home Assistant als Karte mit Klima, Licht und allen schaltbaren Geräten.
import { S, h, icon, on, friendly, callService, entityIcon, stateText, isOn } from './core.js';
import { toggleService } from './tiles.js';

const CONTROL = ['light', 'switch', 'fan', 'cover', 'climate', 'media_player', 'lock', 'input_boolean', 'scene', 'script', 'vacuum', 'humidifier', 'valve', 'button'];
const SHOW = ['binary_sensor'];
const ROOM_ICONS = [
  [/wohn|living/i, 'sofa-outline'], [/schlaf|bed/i, 'bed-outline'], [/küche|kueche|kitchen/i, 'stove'], [/bad|bath|wc|toilet/i, 'shower-head'],
  [/flur|diele|hall|eingang|treppe/i, 'door'], [/büro|buero|office|arbeit/i, 'desk'], [/werkstatt|keller|hobby|garage/i, 'tools'], [/kind|kids/i, 'teddy-bear'],
  [/garten|terrasse|balkon|außen|aussen|outdoor/i, 'flower-outline'], [/ess|dining/i, 'silverware-fork-knife'], [/gäste|gaeste|guest/i, 'bed-single-outline'],
  [/server|technik|hausanschluss/i, 'server'], [/hütte|huette|cabin/i, 'pine-tree'],
];
const roomIcon = (a) => a.icon?.replace('mdi:', '') || ROOM_ICONS.find(([re]) => re.test(a.name))?.[1] || 'floor-plan';

export function renderRooms(view) {
  const root = h('div', { class: 'rooms' });
  view.append(root);

  function members() {
    const by = new Map((S.areas || []).map((a) => [a.area_id, []]));
    for (const [id, area] of Object.entries(S.entityAreas || {})) {
      const st = S.states.get(id);
      if (st && by.has(area) && !st.attributes.hidden) by.get(area).push(st);
    }
    return by;
  }

  function card(area, list) {
    const dom = (st) => st.entity_id.split('.')[0];
    const lights = list.filter((s) => dom(s) === 'light' && !s.attributes.entity_id);
    const lit = lights.filter((s) => s.state === 'on');
    const temp = list.find((s) => s.attributes.device_class === 'temperature' && dom(s) === 'sensor') || list.find((s) => dom(s) === 'climate');
    const hum = list.find((s) => s.attributes.device_class === 'humidity' && dom(s) === 'sensor');
    const tVal = temp ? (dom(temp) === 'climate' ? temp.attributes.current_temperature : Number(temp.state)) : null;
    const lightNames = new Set(lights.map((l) => friendly(l)));
    const ctrl = list.filter((s) => CONTROL.includes(dom(s)) && !(dom(s) === 'switch' && lightNames.has(friendly(s))) && !['unavailable'].includes(s.state));
    const shows = list.filter((s) => SHOW.includes(dom(s)) && ['door', 'window', 'motion', 'occupancy', 'presence', 'moisture', 'smoke', 'opening', 'garage_door'].includes(s.attributes.device_class));
    const short = (st) => friendly(st).replace(new RegExp('^' + area.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*', 'i'), '') || friendly(st);
    const ent = (st, ro) => {
      const d = dom(st);
      const sub = d === 'climate' ? `${st.attributes.current_temperature ?? '–'} → ${st.attributes.temperature ?? '–'} °C`
        : d === 'cover' ? (st.attributes.current_position != null ? `${st.attributes.current_position} %` : stateText(st))
        : d === 'light' && st.state === 'on' && st.attributes.brightness ? `${Math.round((st.attributes.brightness / 255) * 100)} %`
        : d === 'media_player' && st.attributes.media_title ? st.attributes.media_title : stateText(st);
      const alarm = ro && st.state === 'on' && ['door', 'window', 'opening', 'garage_door', 'moisture', 'smoke'].includes(st.attributes.device_class);
      const el = h('button', { class: 'room-ent' + (isOn(st) ? ' on' : '') + (ro ? ' ro' : '') + (alarm ? ' alarm' : ''), title: friendly(st), onclick: ro ? null : () => toggleService(st) },
        icon(entityIcon(st)), h('span', {}, short(st), h('small', {}, sub)));
      if (d === 'light' && st.attributes.rgb_color && st.state === 'on') el.style.setProperty('--tc-rgb', st.attributes.rgb_color.join(', '));
      else if (d === 'light') el.style.setProperty('--tc-rgb', '255, 197, 61');
      return el;
    };
    return h('div', { class: 'room' + (lit.length ? ' lit' : '') },
      h('div', { class: 'room-h' }, h('div', { class: 'room-ic' }, icon(roomIcon(area))),
        h('div', { style: { flex: 1, minWidth: 0 } }, h('h3', {}, area.name),
          h('div', { class: 'room-climate' },
            tVal != null && Number.isFinite(tVal) ? h('span', {}, icon('thermometer'), ' ', h('b', {}, `${tVal.toLocaleString('de-DE', { maximumFractionDigits: 1 })} °C`)) : null,
            hum ? h('span', {}, icon('water-percent'), ' ', h('b', {}, `${Math.round(hum.state)} %`)) : null,
            lights.length ? h('span', {}, `${lit.length}/${lights.length} Licht`) : null)),
        lights.length ? h('button', { class: 'btn sm', title: lit.length ? 'Alle Lichter im Raum aus' : 'Alle Lichter im Raum an',
          onclick: () => callService('light', lit.length ? 'turn_off' : 'turn_on', { entity_id: lights.map((l) => l.entity_id) }) }, icon(lit.length ? 'lightbulb-off-outline' : 'lightbulb-on-outline'), lit.length ? 'Aus' : 'An') : null),
      ctrl.length || shows.length ? h('div', { class: 'room-ents' }, ctrl.slice(0, 12).map((s) => ent(s)), shows.slice(0, 4).map((s) => ent(s, true))) : h('div', { class: 'tile-sub' }, 'Nur Sensoren in diesem Raum'));
  }

  function draw() {
    const by = members();
    const cards = (S.areas || []).filter((a) => by.get(a.area_id)?.length).map((a) => card(a, by.get(a.area_id)));
    root.replaceChildren(...(cards.length ? cards : [h('div', { class: 'empty', style: { gridColumn: '1 / -1' } },
      'Keine Räume gefunden. Lege in Home Assistant unter Einstellungen → Bereiche Räume an und ordne Geräte zu – sie erscheinen hier automatisch.')]));
  }
  let t = 0;
  const later = () => { if (!t) t = setTimeout(() => { t = 0; draw(); }, 150); };
  draw();
  const offs = [on('state', ({ entity_id }) => S.entityAreas?.[entity_id] && later()), on('snapshot', draw)];
  return () => { offs.forEach((o) => o()); clearTimeout(t); };
}
