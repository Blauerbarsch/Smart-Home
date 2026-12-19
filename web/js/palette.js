// Befehlspalette (Strg+K oder „/“): Seiten, Geräte, Projekte, Container finden – und einfache Befehle
// wie „Licht aus“ oder „Wohnzimmer Pause“ direkt ausführen.
import { S, h, icon, api, toast, friendly, entityIcon, stateText, domainOf, callService } from './core.js';

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const TOGGLE = ['light', 'switch', 'fan', 'input_boolean', 'media_player', 'cover', 'scene', 'script', 'lock'];

function score(hay, q) {
  const H = norm(hay), Q = norm(q).trim();
  if (!Q) return 1;
  if (H.startsWith(Q)) return 100;
  if (H.includes(' ' + Q)) return 80;
  if (H.includes(Q)) return 60;
  const words = Q.split(/\s+/);
  return words.every((w) => H.includes(w)) ? 40 : 0;
}

export function openPalette() {
  if (document.querySelector('.palette')) return;
  const input = h('input', { class: 'palette-input', placeholder: 'Suchen oder Befehl – z. B. „Licht aus“, „Energie“, „Kopf“ …', autocomplete: 'off', spellcheck: false });
  const list = h('div', { class: 'palette-list' });
  let items = [], idx = 0, qTimer, cmd = null;
  const back = h('div', { class: 'modal-back palette-back', onmousedown: (e) => e.target === back && close() },
    h('div', { class: 'palette' }, h('div', { class: 'palette-top' }, icon('magnify'), input, h('kbd', {}, 'Esc')), list));
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(items.length - 1, idx + 1); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); paint(); }
    else if (e.key === 'Enter') { e.preventDefault(); items[idx]?.run(); }
  };
  document.addEventListener('keydown', onKey, true);
  document.getElementById('modal-root').append(back);
  input.focus();

  function collect(q) {
    const out = [];
    if (cmd) out.push({ group: 'Befehl', ic: 'console-line', label: `${cmd.label}: ${({ on: 'einschalten', off: 'ausschalten', toggle: 'umschalten', pause: 'pausieren', play: 'abspielen', next: 'nächster Titel', open: 'öffnen', close: 'schließen' })[cmd.op] || cmd.op}`, sub: cmd.entity, s: 1000,
      run: async () => { close(); const r = await api('/quick', { body: { text: input.value } }).catch((e) => toast(e.message, true)); if (r?.handled) toast(r.reply); } });
    for (const t of S.tabs) {
      const sc = score(t.name, q);
      if (sc) out.push({ group: 'Seite', ic: t.icon || 'view-dashboard', label: t.name, s: sc + 5, run: () => { close(); location.hash = t.id; } });
    }
    if (score('Einstellungen', q)) out.push({ group: 'Seite', ic: 'cog-outline', label: 'Einstellungen', s: score('Einstellungen', q), run: () => { close(); location.hash = 'settings'; } });
    if (q.trim().length >= 2) {
      for (const st of S.states.values()) {
        const d = domainOf(st.entity_id);
        if (['update', 'device_tracker', 'button', 'event', 'stt', 'tts', 'wake_word', 'conversation', 'zone', 'image'].includes(d)) continue;
        const sc = Math.max(score(friendly(st), q), score(st.entity_id, q) - 10);
        if (!sc) continue;
        const canToggle = TOGGLE.includes(d);
        out.push({ group: 'Gerät', ic: entityIcon(st), label: friendly(st), sub: `${stateText(st)} · ${st.entity_id}`, s: sc,
          run: () => {
            if (!canToggle) { close(); return toast(`${friendly(st)}: ${stateText(st)}`); }
            close();
            if (['scene', 'script'].includes(d)) callService(d, 'turn_on', { entity_id: st.entity_id });
            else if (d === 'media_player') callService(d, 'media_play_pause', { entity_id: st.entity_id });
            else if (d === 'lock') callService(d, st.state === 'locked' ? 'unlock' : 'lock', { entity_id: st.entity_id });
            else callService(d === 'cover' ? 'cover' : 'homeassistant', 'toggle', { entity_id: st.entity_id });
            toast(`${friendly(st)} umgeschaltet`);
          } });
      }
      for (const p of S.projects) {
        const sc = score(p.name + ' ' + (p.repo || ''), q);
        if (sc) out.push({ group: 'Projekt', ic: 'hammer-wrench', label: p.name, sub: p.repo || '', s: sc, run: () => { close(); location.hash = `workshop/${p.id}`; } });
      }
      for (const [kind, list] of [['vm', S.unraid?.vms], ['container', S.unraid?.containers]]) {
        for (const x of list || []) {
          const sc = score(x.name, q);
          if (sc) out.push({ group: kind === 'vm' ? 'VM' : 'Container', ic: kind === 'vm' ? 'monitor' : 'docker', label: x.name, sub: x.state, s: sc - 5, run: () => { close(); location.hash = 'server'; } });
        }
      }
    }
    return out.sort((a, b) => b.s - a.s).slice(0, 40);
  }

  function paint() {
    let last = '';
    list.replaceChildren(...items.flatMap((it, i) => {
      const headRow = it.group !== last ? h('div', { class: 'palette-group' }, (last = it.group)) : null;
      return [headRow, h('button', { class: 'palette-item' + (i === idx ? ' on' : ''), onmouseenter: () => { idx = i; paint(); }, onclick: () => it.run() },
        icon(it.ic), h('span', { class: 'grow' }, it.label, it.sub ? h('small', {}, it.sub) : null), i === idx ? h('kbd', {}, '↵') : null)];
    }), items.length ? null : h('div', { class: 'empty' }, 'Nichts gefunden'));
    list.querySelector('.palette-item.on')?.scrollIntoView({ block: 'nearest' });
  }

  const update = () => {
    idx = 0;
    items = collect(input.value);
    paint();
    clearTimeout(qTimer);
    if (input.value.trim().length >= 3) {
      qTimer = setTimeout(async () => {
        const r = await api('/quick', { body: { text: input.value, dry: true } }).catch(() => null);
        const st = r?.match ? S.states.get(r.match.entity) : null;
        cmd = r?.match ? { ...r.match, label: st ? friendly(st) : r.match.label } : null;
        items = collect(input.value); paint();
      }, 180);
    } else cmd = null;
  };
  input.addEventListener('input', update);
  update();
}

export function installPalette() {
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) { e.preventDefault(); openPalette(); }
  });
}
