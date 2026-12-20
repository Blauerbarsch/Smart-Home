// Verteilerplaner: Unterverteilung mit Hutschienen-Reihen, Geräten, Stromkreisen, Räumen – und Beschriftungsstreifen.
import { S, h, icon, api, toast, ent, friendly, stateText, modal } from './core.js';
import { pickEntity } from './editor.js';

const KINDS = {
  ls: { name: 'Leitungsschutzschalter', te: 1, rating: 'B16', icon: 'electric-switch' },
  ls3: { name: 'LS 3-polig', te: 3, rating: 'B16 3p', icon: 'electric-switch' },
  fi: { name: 'FI / RCD', te: 4, rating: '40 A 30 mA Typ A', icon: 'shield-half-full' },
  fi_ls: { name: 'FI/LS (RCBO)', te: 2, rating: 'B16 30 mA', icon: 'shield-check-outline' },
  hs: { name: 'Hauptschalter', te: 3, rating: '63 A', icon: 'power' },
  sls: { name: 'SLS (selektiv)', te: 3, rating: 'E35 A', icon: 'fuse' },
  uess: { name: 'Überspannungsschutz', te: 4, rating: 'Typ 1+2', icon: 'flash-alert-outline' },
  relay: { name: 'Schütz / Relais', te: 1, rating: '', icon: 'electric-switch-closed' },
  meter: { name: 'Zähler / Messung', te: 2, rating: '', icon: 'meter-electric-outline' },
  terminal: { name: 'Klemme / N-Block', te: 1, rating: '', icon: 'connection' },
  empty: { name: 'Leerplatz / Blende', te: 1, rating: '', icon: 'minus' },
};
const rid = () => Math.random().toString(36).slice(2, 9);

export function renderPanel(view, actions) {
  let P = null, sel = null, saveT = null, search = '';
  const root = h('div', { class: 'panel-page' });
  view.append(root);
  actions.prepend(
    h('button', { class: 'btn icon', title: 'Beschriftungsstreifen drucken', onclick: () => printStrips() }, icon('printer-outline')),
    h('button', { class: 'btn icon', title: 'Als Datei sichern', onclick: () => exportJson() }, icon('download-outline')));

  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(async () => {
      try { const r = await api('/panel', { method: 'PUT', body: P }); P.checks = r.checks; drawSide(); } catch (e) { toast(e.message, true); }
    }, 500);
  };
  const find = (id) => { for (const r of P.rows) { const i = r.modules.findIndex((m) => m.id === id); if (i >= 0) return [r, i]; } return [null, -1]; };
  // FI wirkt auf die folgenden Geräte, auch über die Reihe hinaus, bis zum nächsten FI/Hauptschalter (wie server/panel.js)
  const rcdFor = (row, m) => { let rcd = null; for (const r of P.rows) for (const x of r.modules) { if (x === m) return rcd; if (x.kind === 'fi') rcd = x; if (x.kind === 'hs') rcd = null; } return rcd; };

  function board() {
    return h('div', { class: 'card' },
      h('h3', {}, icon('fuse'), h('input', { class: 'title-input', value: P.name, oninput: (e) => { P.name = e.target.value; save(); } }),
        h('span', { class: 'spacer' }),
        h('input', { class: 'input', placeholder: 'Suchen: Raum, Stromkreis …', value: search, style: { maxWidth: '220px' }, oninput: (e) => { search = e.target.value.toLowerCase().trim(); for (const el of boardEl.querySelectorAll('.mod')) el.style.opacity = search && !el.dataset.hay.includes(search) ? 0.25 : 1; } })),
      h('div', { class: 'dist', style: { '--cols': P.rowWidth } }, P.rows.map((row, ri) => {
        const used = row.modules.reduce((a, m) => a + m.width, 0);
        return h('div', { class: 'dist-row' + (row.modules.some((m) => m.width === 1 && (m.circuit || m.rooms)) ? ' has-narrow' : '') },
          row.modules.map((m) => {
            const hay = [m.label, m.circuit, m.rooms, m.note].join(' ').toLowerCase();
            const dim = search && !hay.includes(search);
            const warn = (P.checks || []).some((c) => c.level !== 'info' && c.id === m.id);
            const live = m.entity ? ent(m.entity) : null;
            return h('div', { class: `mod ${m.kind}${sel === m.id ? ' sel' : ''}${m.width === 1 ? ' narrow' : ''}`, 'data-hay': hay, style: { '--te': m.width, opacity: dim ? 0.25 : 1 }, title: [m.circuit, m.rooms].filter(Boolean).join(' – '),
              onclick: () => { sel = m.id; draw(); } },
            m.kind === 'terminal' || m.kind === 'empty' ? null : h('div', { class: 'lever' }),
            h('div', { class: 'lab' }, m.kind === 'empty' ? '' : m.label || KINDS[m.kind]?.name.split(' ')[0] || ''),
            h('div', { class: 'rat' }, live ? stateText(live) : m.rating),
            warn ? h('span', { class: 'warn-dot' }) : null,
            h('div', { class: 'strip' }, m.circuit || m.rooms || ''));
          }),
          used < P.rowWidth ? h('button', { class: 'add-mod', style: { '--te': P.rowWidth - used }, title: 'Gerät hinzufügen', onclick: () => addModule(row) }, icon('plus')) : null,
          h('span', { class: 'rown' }, `Reihe ${ri + 1}`),
          h('span', { class: 'free' }, `${used}/${P.rowWidth} TE`));
      })),
      h('div', { class: 'panel-tools' },
        h('button', { class: 'btn sm', onclick: () => { P.rows.push({ id: rid(), modules: [] }); save(); draw(); } }, icon('plus'), 'Reihe'),
        P.rows.length > 1 ? h('button', { class: 'btn sm', onclick: () => {
          const drop = () => { P.rows.pop(); sel = null; save(); draw(); };
          if (!P.rows.at(-1).modules.length) return drop();
          modal('Letzte Reihe entfernen?', h('p', { class: 'note-text' }, `Reihe ${P.rows.length} enthält ${P.rows.at(-1).modules.length} Geräte – sie werden mit entfernt.`),
            { actions: (c) => [h('button', { class: 'btn', onclick: c }, 'Abbrechen'), h('button', { class: 'btn danger', onclick: () => { c(); drop(); } }, icon('delete-outline'), 'Entfernen')] });
        } }, icon('minus'), 'Reihe') : null,
        h('label', { class: 'tile-sub', style: { display: 'flex', alignItems: 'center', gap: '6px' } }, 'Breite',
          h('select', { class: 'input', style: { width: 'auto', padding: '4px 8px' }, onchange: (e) => { P.rowWidth = Number(e.target.value); save(); draw(); } },
            [12, 14, 18, 24].map((n) => h('option', { value: n, selected: P.rowWidth === n }, `${n} TE`)))),
        h('button', { class: 'btn sm', title: 'LS der Reihe nach F1, F2 … nennen, FI als Q1, Q2 …', onclick: () => autoLabel() }, icon('format-list-numbered'), 'Durchnummerieren'),
        h('input', { class: 'input', placeholder: 'Ort, z. B. Flur EG', value: P.location, style: { maxWidth: '200px', marginLeft: 'auto' }, oninput: (e) => { P.location = e.target.value; save(); } })));
  }

  function addModule(row) {
    const box = h('div', { class: 'res-grid' }, Object.entries(KINDS).map(([k, v]) => h('button', { class: 'res-card', style: { textAlign: 'left', cursor: 'pointer' }, onclick: () => {
      const m = { id: rid(), kind: k, label: '', rating: v.rating, width: v.te, circuit: '', rooms: '', cable: k === 'ls' ? 'NYM-J 3x1,5' : '', phase: '', sockets: false, entity: '', note: '' };
      row.modules.push(m); sel = m.id; close(); save(); draw();
    } }, h('div', { class: 'res-top' }, h('div', { class: 'res-icon' }, icon(v.icon)), h('div', {}, h('div', { class: 'tile-name' }, v.name), h('div', { class: 'tile-sub' }, `${v.te} TE${v.rating ? ' · ' + v.rating : ''}`))))));
    const close = modalSimple('Gerät hinzufügen', box);
  }

  // Links/rechts tauschen; am Reihenende wandert das Gerät in die Nachbarreihe
  function move(row, i, dir) {
    const j = i + dir, ri = P.rows.indexOf(row);
    if (j >= 0 && j < row.modules.length) [row.modules[j], row.modules[i]] = [row.modules[i], row.modules[j]];
    else {
      const other = P.rows[ri + dir];
      if (!other) return;
      const [m] = row.modules.splice(i, 1);
      dir > 0 ? other.modules.unshift(m) : other.modules.push(m);
    }
    save(); draw();
  }

  function autoLabel() {
    let f = 1, q = 1;
    for (const r of P.rows) for (const m of r.modules) {
      if (['ls', 'ls3', 'fi_ls', 'sls'].includes(m.kind)) m.label = `F${f++}`;
      else if (['fi', 'hs'].includes(m.kind)) m.label = `Q${q++}`;
    }
    save(); draw();
  }

  function editor() {
    const [row, i] = sel ? find(sel) : [null, -1];
    if (!row) {
      return h('div', { class: 'card' }, h('h3', {}, icon('gesture-tap'), 'Gerät wählen'),
        h('p', { class: 'note-text' }, 'Auf ein Gerät im Verteiler tippen, um Stromkreis, Räume, Leitung und Phase einzutragen. Mit „+“ am Reihenende kommt ein neues dazu.'));
    }
    const m = row.modules[i];
    const set = (k, v) => { m[k] = v; save(); drawBoard(); };
    const inp = (k, ph, type = 'text') => h('input', { class: 'input', type, value: m[k] ?? '', placeholder: ph, oninput: (e) => set(k, type === 'number' ? Math.min(8, Math.max(1, Math.round(Number(e.target.value)) || 1)) : e.target.value) });
    const rcd = rcdFor(row, m);
    const lbl = h('span', {}, m.entity ? friendly(ent(m.entity), m.entity) : 'kein Sensor');
    return h('div', { class: 'card' },
      h('h3', {}, icon(KINDS[m.kind]?.icon || 'fuse'), m.label || KINDS[m.kind]?.name || 'Gerät', h('span', { class: 'spacer' }),
        h('button', { class: 'btn icon sm', title: 'Nach links', onclick: () => move(row, i, -1) }, icon('chevron-left')),
        h('button', { class: 'btn icon sm', title: 'Nach rechts', onclick: () => move(row, i, 1) }, icon('chevron-right')),
        h('button', { class: 'btn icon sm danger', title: 'Entfernen', onclick: () => { row.modules.splice(i, 1); sel = null; save(); draw(); } }, icon('delete-outline'))),
      h('div', { class: 'row' }, fieldS('Bezeichnung', inp('label', 'F1')), fieldS('Art', h('select', { class: 'input', onchange: (e) => { set('kind', e.target.value); draw(); } },
        Object.entries(KINDS).map(([k, v]) => h('option', { value: k, selected: m.kind === k }, v.name))))),
      h('div', { class: 'row' }, fieldS('Nennwert', inp('rating', 'B16')), fieldS('Breite (TE)', inp('width', '1', 'number'))),
      fieldS('Stromkreis', inp('circuit', 'z. B. Steckdosen Küche Arbeitsplatte')),
      fieldS('Räume', inp('rooms', 'Küche, Flur')),
      h('div', { class: 'row' }, fieldS('Leitung', inp('cable', 'NYM-J 3x1,5')), fieldS('Phase', h('select', { class: 'input', onchange: (e) => set('phase', e.target.value) }, ['', 'L1', 'L2', 'L3', 'L1-3'].map((p) => h('option', { value: p, selected: m.phase === p }, p || '–'))))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: m.sockets, onchange: (e) => set('sockets', e.target.checked) }), ' Steckdosenkreis (braucht FI/RCD)'),
      fieldS('Messung aus Home Assistant (optional)', h('button', { class: 'btn', style: { justifyContent: 'flex-start' }, onclick: async () => { const id = await pickEntity({ domains: ['sensor'] }); if (id) { lbl.textContent = friendly(ent(id), id); set('entity', id); } } }, icon('flash'), lbl)),
      fieldS('Notiz', h('textarea', { class: 'input', rows: 2, oninput: (e) => set('note', e.target.value) }, m.note || '')),
      rcd ? h('div', { class: 'tile-sub', style: { whiteSpace: 'normal' } }, icon('shield-half-full'), ` hinter ${rcd.label || 'FI'} (${rcd.rating})`) : null);
  }

  function checksCard() {
    const list = P.checks || [];
    return h('div', { class: 'card checks' }, h('h3', {}, icon(list.some((c) => c.level === 'bad') ? 'alert-outline' : 'check-decagram-outline'), 'Prüfung'),
      list.length ? h('div', { class: 'list' }, list.map((c) => h('div', { class: 'list-item ' + c.level }, icon(c.level === 'bad' ? 'alert-circle' : c.level === 'warn' ? 'alert' : 'information-outline'), h('span', { class: 'grow', style: { whiteSpace: 'normal' } }, c.text))))
        : h('div', { class: 'empty' }, 'Keine Auffälligkeiten'),
      h('div', { class: 'tile-sub', style: { marginTop: '8px', whiteSpace: 'normal' } }, 'Einfache Plausibilitätsprüfung – ersetzt keine Prüfung nach DIN VDE.'));
  }

  function fieldS(label, input) { return h('label', { class: 'field' }, h('span', {}, label), input); }
  const modalSimple = (title, content) => modal([icon('plus'), title], content, { wide: true });

  let boardEl, sideEl;
  function drawBoard() { const n = board(); boardEl.replaceWith(n); boardEl = n; }
  function drawSide() { const n = h('div', {}, editor(), checksCard()); sideEl.replaceWith(n); sideEl = n; }
  function draw() {
    boardEl = board(); sideEl = h('div', {}, editor(), checksCard());
    root.replaceChildren(boardEl, sideEl);
  }

  function printStrips() {
    const strips = h('div', { id: 'print-strip' }, h('h3', { style: { font: '12pt Arial', color: '#000' } }, `${P.name}${P.location ? ' – ' + P.location : ''}`),
      P.rows.map((r) => h('div', { class: 'print-strip' }, r.modules.map((m) => h('div', { style: { '--te': m.width } }, h('b', {}, m.label || ''), h('span', {}, m.circuit || m.rooms || ''))))));
    document.body.append(strips);
    setTimeout(() => { window.print(); strips.remove(); }, 50);
  }
  function exportJson() {
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(P, null, 2)], { type: 'application/json' })), download: `verteiler-${(P.name || 'plan').replace(/\W+/g, '-')}.json` });
    document.body.append(a); a.click(); a.remove();
  }

  api('/panel').then((p) => { P = p; draw(); }).catch((e) => root.replaceChildren(h('div', { class: 'empty' }, e.message)));
  // Live-Messwerte nachführen – aber nicht, während im Verteiler gerade getippt wird
  const iv = setInterval(() => { if (P && boardEl && !boardEl.contains(document.activeElement) && P.rows.some((r) => r.modules.some((m) => m.entity))) drawBoard(); }, 10000);
  return () => clearInterval(iv);
}
