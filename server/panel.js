// Verteilerplaner: Hutschienen-Reihen mit Schutzgeräten, Stromkreisen und Räumen.
// Prüft typische Fehler (Steckdosenkreis ohne FI, Querschnitt zu klein für den LS, voller Verteiler).
import { readJson, writeJson } from './store.js';

const FILE = 'panel.json';
const blank = () => ({
  name: 'Unterverteilung',
  location: '',
  rowWidth: 12,
  rows: [
    { id: 'r1', modules: [] },
    { id: 'r2', modules: [] },
    { id: 'r3', modules: [] },
  ],
  updated: Date.now(),
});

export function get() {
  return readJson(FILE, null) || blank();
}
export function save(p) {
  const clean = {
    name: String(p.name || 'Unterverteilung').slice(0, 80),
    location: String(p.location || '').slice(0, 120),
    rowWidth: Math.min(24, Math.max(6, Number(p.rowWidth) || 12)),
    rows: (p.rows || []).slice(0, 12).map((r, i) => ({
      id: String(r.id || 'r' + (i + 1)),
      modules: (r.modules || []).slice(0, 40).map((m) => ({
        id: String(m.id || Math.random().toString(36).slice(2, 9)),
        kind: String(m.kind || 'ls'),
        label: String(m.label || '').slice(0, 20),
        rating: String(m.rating || '').slice(0, 30),
        width: Math.min(8, Math.max(1, Number(m.width) || 1)),
        circuit: String(m.circuit || '').slice(0, 120),
        rooms: String(m.rooms || '').slice(0, 120),
        cable: String(m.cable || '').slice(0, 40),
        phase: String(m.phase || '').slice(0, 6),
        sockets: Boolean(m.sockets),
        entity: m.entity ? String(m.entity) : '',
        note: String(m.note || '').slice(0, 300),
      })),
    })),
    updated: Date.now(),
  };
  writeJson(FILE, clean);
  return clean;
}

const AMPS = (rating) => Number(String(rating).match(/(\d+(?:[.,]\d+)?)\s*A?\b/)?.[1]?.replace(',', '.')) || null;
// „NYM-J 3x1,5“, „3 x 2.5 mm²“ oder einfach „1,5“
const MM2 = (cable) => { const s = String(cable || ''); const m = s.match(/x\s*(\d+(?:[.,]\d+)?)/i) || s.match(/^\s*(\d+(?:[.,]\d+)?)\s*(?:mm²?|qmm)?\s*$/i); return Number(m?.[1]?.replace(',', '.')) || null; };
// Faustwerte für Mantelleitung, Verlegeart C, 3 belastete Adern (vereinfachte Belastbarkeit)
const MAX_LS = { 1.5: 16, 2.5: 20, 4: 25, 6: 32, 10: 50, 16: 63 };

/** Prüfungen – Hinweise, keine Normauslegung. */
export function check(p = get()) {
  const out = [];
  // Ein FI schützt die folgenden Geräte – auch in den nächsten Reihen, bis ein neuer FI oder Hauptschalter kommt.
  let rcd = null;
  for (const [ri, row] of p.rows.entries()) {
    const used = row.modules.reduce((a, m) => a + m.width, 0);
    if (used > p.rowWidth) out.push({ level: 'bad', text: `Reihe ${ri + 1}: ${used} TE belegt, aber nur ${p.rowWidth} TE Platz.` });
    for (const m of row.modules) {
      if (m.kind === 'fi') rcd = m;
      if (m.kind === 'hs') rcd = null;
      if (['ls', 'ls3'].includes(m.kind) && m.sockets && !rcd) out.push({ level: 'bad', id: m.id, text: `${m.label || 'LS'} (${m.circuit || 'Stromkreis'}): Steckdosenkreis ohne vorgeschalteten FI/RCD.` });
      const a = AMPS(m.rating), q = MM2(m.cable);
      if (['ls', 'ls3', 'fi_ls'].includes(m.kind) && a && q && MAX_LS[q] && a > MAX_LS[q]) out.push({ level: 'warn', id: m.id, text: `${m.label || 'LS'}: ${m.rating} auf ${m.cable} – Querschnitt für den Nennstrom prüfen (Richtwert max. ${MAX_LS[q]} A).` });
      if (['ls', 'ls3', 'fi_ls'].includes(m.kind) && !m.circuit) out.push({ level: 'info', id: m.id, text: `${m.label || 'Ein LS'} in Reihe ${ri + 1} hat noch keine Beschreibung.` });
    }
  }
  const fis = p.rows.flatMap((r) => r.modules).filter((m) => m.kind === 'fi');
  if (!fis.length && p.rows.some((r) => r.modules.some((m) => m.kind === 'ls'))) out.push({ level: 'warn', text: 'Kein FI/RCD im Verteiler eingetragen.' });
  return out;
}

/** Suche für die KI: „Welche Sicherung ist die Küche?“ */
export function lookup(q) {
  const p = get();
  // Alle Suchwörter müssen vorkommen; Füllwörter aus ganzen Fragen fallen weg
  const words = String(q || '').toLowerCase().split(/[^a-z0-9äöüß]+/).filter((w) => w.length > 1 && !['die', 'der', 'das', 'welche', 'sicherung', 'ist', 'fuer', 'für', 'wo', 'vom', 'von', 'im', 'in'].includes(w));
  const hits = [];
  let rcd = null;
  for (const [ri, row] of p.rows.entries()) {
    for (const m of row.modules) {
      if (m.kind === 'fi') rcd = m;
      if (m.kind === 'hs') rcd = null;
      const hay = [m.label, m.circuit, m.rooms, m.note].join(' ').toLowerCase();
      if (words.every((w) => hay.includes(w))) hits.push({ reihe: ri + 1, bezeichnung: m.label, art: m.kind, nennwert: m.rating, stromkreis: m.circuit, raeume: m.rooms, leitung: m.cable, phase: m.phase, fi: m.kind === 'fi_ls' ? 'eingebaut' : rcd && rcd !== m ? rcd.label || rcd.rating : undefined });
    }
  }
  return { verteiler: p.name, ort: p.location, treffer: hits.slice(0, 30), hinweise: check(p).map((c) => c.text) };
}
