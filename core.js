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

  function calcular(dia) {
    const acts = (dia && dia.actividades) || {};
    let total = 0, hechas = 0, noAplica = 0;
    for (const [k] of ACTIVIDADES) {
      const n = evaluar(acts[k]);
      if (n === null || Number.isNaN(n)) continue;
      total += n;
      if (n > 0) hechas++;
      if (n === 0) noAplica++;
    }
    const w = minutosHora(dia && dia.despertar), b = minutosHora(dia && dia.acostarse);
    const despierto = w === null || b === null ? null : (b < w ? b + 1440 - w : b - w);
    const aplican = ACTIVIDADES.length - noAplica;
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
  function diasMeta(a, m, ini, fin, finde) {
    let c = 0;
    for (let d = ini; d <= fin; d++) { const w = diaSemana(a, m, d); if (finde || (w > 0 && w < 6)) c++; }
    return c;
  }
  const api = { ACTIVIDADES, METAS, MESES, SEMANAS, evaluar, calcular, minutosHora, diasDelMes, diaSemana, iso, semanas, diasMeta };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
