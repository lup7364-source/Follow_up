/* Calculations: the same rules as the formulas in the original sheet. */
(function (root) {
  const ACTIVIDADES = [
    ['meditation','Meditation'],['workout','Workout'],['transportation','Transportation'],['driving','Driving'],
    ['learning','Learning'],['chinese','Chinese class'],['trading','Trading class'],['reading','Reading'],
    ['chores','Chores'],['fam','Fam time'],['spare','Spare time'],['work','Work'],['selfdev','Self dev act'],
    ['exchange','Language exchange'],['legal','Legal, org and doc'],['travel','Travel'],['friends','Friends']
  ];
  // Default goals: [key, minutes per day, counts weekends]. You can change them on the Goals tab.
  const METAS = [['meditation',15,true],['workout',60,false],['learning',30,false],['chinese',30,false],['trading',30,false],['reading',30,true]];
  const MESES = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEPT','OCT','NOV','DEC'];
  const SEMANAS = ['CJ','CF','CM','CA','CMA','CJUN','CJUL','CAUG','CSEPT','COCT','CNOV','CDEC'];

  // Accepts "45" or sums such as "24+90+70", as in the sheet. Returns a number or null.
  function evaluar(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return v;
    const s = String(v).replace(/\s/g, '').replace(/,/g, '.');
    if (!/^[\d.+\-*\/()]+$/.test(s) || s.includes('**') || s.includes('//')) return NaN;
    try { const n = Function('"use strict";return (' + s + ')')(); return Number.isFinite(n) ? n : NaN; }
    catch (e) { return NaN; }
  }
  const minutosHora = t => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + m; };

  // Each activity has periods [from, to): adding or removing one only affects days from that date on.
  const BASE = ACTIVIDADES.map(([k, n]) => ({ k, n, p: [[null, null]] }));
  const activa = (a, fecha) => a.p.some(([d, h]) => (!d || fecha >= d) && (!h || fecha < h));
  // Activities of one day: the active ones, plus any that already has something written on that day.
  const activasEn = (lista, fecha, acts) => lista.filter(a => activa(a, fecha) || evaluar(acts?.[a.k]) !== null);

  // Rules from 2027 on, for activities with a goal (goals = Map: key -> true if it applies every day):
  // on the days it applies it always counts; a Mon to Fri goal is optional on weekends and only counts if done.
  const REGLA_DESDE = '2027-01-01';
  const finDeSemana = fecha => [0, 6].includes(new Date(fecha + 'T00:00:00Z').getUTCDay());
  const opcional = (metas, k, fecha) => metas.has(k) && !metas.get(k) && finDeSemana(fecha);

  // Writes the day the way your sheet expects it for the download: 0 = does not apply, empty = not done.
  function comoHoja(dia, metas) {
    if (!(dia.fecha >= REGLA_DESDE)) return dia;
    const actividades = { ...dia.actividades };
    for (const k of metas.keys()) {
      const n = evaluar(actividades[k]);
      if (opcional(metas, k, dia.fecha)) { if (!(n > 0)) actividades[k] = 0; }
      else if (n === 0) delete actividades[k];
    }
    return { ...dia, actividades };
  }

  function calcular(dia, lista = BASE, metas = new Map()) {
    const acts = (dia && dia.actividades) || {};
    const delDia = activasEn(lista, (dia && dia.fecha) || '9999-12-31', acts);
    let total = 0, hechas = 0, noAplica = 0;
    for (const { k } of delDia) {
      const n = evaluar(acts[k]);
      const regla = dia && dia.fecha >= REGLA_DESDE && metas.has(k);
      if (regla && opcional(metas, k, dia.fecha) && !(n > 0)) { noAplica++; continue; }
      if (n === null || Number.isNaN(n)) continue;
      total += n;
      if (n > 0) hechas++;
      if (n === 0 && !regla) noAplica++;
    }
    const w = minutosHora(dia && dia.despertar), b = minutosHora(dia && dia.acostarse);
    const despierto = w === null || b === null ? null : (b < w ? b + 1440 - w : b - w);
    const aplican = delDia.length - noAplica;
    return { total, despierto, productividad: despierto ? total / despierto : null, cumplimiento: aplican ? hechas / aplican : null };
  }

  const diasDelMes = (a, m) => new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  const diaSemana = (a, m, d) => new Date(Date.UTC(a, m, d)).getUTCDay();
  const iso = (a, m, d) => `${a}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  // Sunday to Saturday weeks inside the month; extra ones are merged into the last.
  function semanas(a, m, max) {
    const out = []; const n = diasDelMes(a, m);
    let ini = 1;
    for (let d = 1; d <= n; d++) if (diaSemana(a, m, d) === 6 || d === n) { out.push([ini, d]); ini = d + 1; }
    while (out.length > max) { const u = out.pop(); out[out.length - 1][1] = u[1]; }
    return out;
  }
  function diasMeta(a, m, ini, fin, finde, actividad) {
    let c = 0;
    for (let d = ini; d <= fin; d++) { const w = diaSemana(a, m, d); if ((finde || (w > 0 && w < 6)) && (!actividad || activa(actividad, iso(a, m, d)))) c++; }
    return c;
  }
  const api = { BASE, REGLA_DESDE, comoHoja, opcional, activa, activasEn, ACTIVIDADES, METAS, MESES, SEMANAS, evaluar, calcular, minutosHora, diasDelMes, diaSemana, iso, semanas, diasMeta };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
