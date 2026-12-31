/* Reads your Excel and fills it again. Only the needed cells change; the rest of the file stays as it was. */
(function (root) {
  const C = typeof module !== 'undefined' ? require('./core.js') : root.Core;
  const FILAS_ACT = C.ACTIVIDADES.map((a, i) => [a[0], 8 + i]);

  const colNum = s => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  const colLet = n => { let s = ''; while (n > 0) { s = String.fromCharCode(65 + (n - 1) % 26) + s; n = Math.floor((n - 1) / 26); } return s; };
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

  const reCelda = ref => new RegExp(`<c r="${ref}"(?=[ />])([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`);
  function leer(xml, ref) {
    const m = xml.match(reCelda(ref));
    if (!m) return null;
    const cuerpo = m[2] || '';
    const f = cuerpo.match(/<f(?: [^>]*)?>([\s\S]*?)<\/f>/), v = cuerpo.match(/<v>([\s\S]*?)<\/v>/);
    const s = m[1].match(/ s="(\d+)"/), t = m[1].match(/ t="(\w+)"/);
    return { todo: m[0], s: s && s[1], t: t && t[1], f: f ? unesc(f[1]) : null, v: v ? v[1] : null };
  }
  // content: null (empty), number or {f:'formula'}
  function escribir(xml, ref, contenido, estiloRef) {
    const actual = leer(xml, ref);
    const s = (actual && actual.s) || (estiloRef && (leer(xml, estiloRef) || {}).s);
    const at = `r="${ref}"` + (s ? ` s="${s}"` : '');
    const nueva = contenido === null ? `<c ${at}/>`
      : contenido.texto !== undefined ? `<c ${at} t="inlineStr"><is><t>${esc(contenido.texto)}</t></is></c>`
      : typeof contenido === 'number' ? `<c ${at}><v>${contenido}</v></c>`
      : `<c ${at}><f>${esc(contenido.f)}</f></c>`;
    if (actual) return xml.replace(actual.todo, () => nueva);
    if (contenido === null) return xml;
    const [, col, fila] = ref.match(/^([A-Z]+)(\d+)$/);
    const reFila = new RegExp(`<row r="${fila}"([^>]*?)(?:/>|>([\\s\\S]*?)</row>)`);
    const m = xml.match(reFila);
    if (!m) {
      const despues = [...xml.matchAll(/<row r="(\d+)"/g)].find(x => +x[1] > +fila);
      const filaNueva = `<row r="${fila}">${nueva}</row>`;
      return despues ? xml.slice(0, despues.index) + filaNueva + xml.slice(despues.index) : xml.replace('</sheetData>', () => filaNueva + '</sheetData>');
    }
    const celdas = (m[2] || '').match(/<c r="[A-Z]+\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || [];
    let i = celdas.findIndex(c => colNum(c.match(/r="([A-Z]+)/)[1]) > colNum(col));
    celdas.splice(i < 0 ? celdas.length : i, 0, nueva);
    return xml.replace(m[0], () => `<row r="${fila}"${m[1]}>${celdas.join('')}</row>`);
  }

  async function mapaHojas(zip) {
    const wb = await zip.file('xl/workbook.xml').async('string');
    const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    const destino = {};
    for (const r of rels.match(/<Relationship [^>]+>/g)) destino[r.match(/Id="([^"]+)"/)[1]] = r.match(/Target="([^"]+)"/)[1].replace(/^\/?(xl\/)?/, 'xl/');
    const hojas = {};
    for (const h of wb.match(/<sheet [^>]+>/g)) hojas[unesc(h.match(/name="([^"]+)"/)[1])] = destino[h.match(/r:id="([^"]+)"/)[1]];
    const faltan = [...C.MESES, ...C.SEMANAS, 'MAIN C'].filter(n => !hojas[n]);
    if (faltan.length) throw new Error('This file does not look like your template. Missing sheets: ' + faltan.join(', '));
    return hojas;
  }

  const aHora = v => { const t = Math.round((Number(v) % 1) * 1440) % 1440; return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };

  function leerDia(xml, col) {
    const d = { despertar: null, acostarse: null, actividades: {} };
    for (const [campo, fila] of [['despertar', 2], ['acostarse', 3]]) {
      const c = leer(xml, col + fila);
      if (c && c.v !== null && c.t !== 's') d[campo] = aHora(c.v);
    }
    for (const [k, fila] of FILAS_ACT) {
      const c = leer(xml, col + fila);
      if (!c) continue;
      if (c.f !== null) d.actividades[k] = c.f;
      else if (c.v !== null && c.t !== 's') d.actividades[k] = Number(c.v);
    }
    return d;
  }
  const tieneDatos = d => !!(d.despertar || d.acostarse || Object.values(d.actividades).some(v => C.evaluar(v) > 0));

  async function importar(JSZip, bytes, anio) {
    const zip = await JSZip.loadAsync(bytes), hojas = await mapaHojas(zip), dias = [];
    for (let m = 0; m < 12; m++) {
      const xml = await zip.file(hojas[C.MESES[m]]).async('string');
      for (let d = 1; d <= C.diasDelMes(anio, m); d++) {
        const dia = leerDia(xml, colLet(d + 1));
        if (tieneDatos(dia)) dias.push({ fecha: C.iso(anio, m, d), ...dia });
      }
    }
    return dias;
  }

  function rellenarMes(xml, anio, m, porFecha) {
    for (let d = 1; d <= C.diasDelMes(anio, m); d++) {
      const col = colLet(d + 1), dia = porFecha[C.iso(anio, m, d)] || { actividades: {} };
      for (const [campo, fila] of [['despertar', 2], ['acostarse', 3]]) {
        const c = leer(xml, col + fila), nuevo = dia[campo] || null;
        const viejo = c && c.v !== null ? aHora(c.v) : null;
        if (nuevo !== viejo) xml = escribir(xml, col + fila, nuevo ? C.minutosHora(nuevo) / 1440 : null, 'B' + fila);
      }
      for (const [k, fila] of FILAS_ACT) {
        const c = leer(xml, col + fila), v = dia.actividades ? dia.actividades[k] : undefined;
        const viejo = !c ? null : c.f !== null ? c.f : c.v !== null ? Number(c.v) : null;
        let nuevo = v === undefined || v === '' ? null : v;
        if (nuevo === viejo) continue;
        if (typeof nuevo === 'string') {
          const n = C.evaluar(nuevo);
          if (Number.isNaN(n)) nuevo = null;
          else nuevo = /^\d+(\.\d+)?$/.test(nuevo.trim()) ? n : { f: nuevo.replace(/\s/g, '').replace(/,/g, '.') };
        }
        xml = escribir(xml, col + fila, nuevo, 'B' + fila);
      }
    }
    return xml;
  }

  // Leap years: add the 29 February column by copying the 28th.
  function agregarDia29(xml) {
    const escribirDesplazada = (fila, f, salto) => {
      if (f === null) return;
      const nueva = f.replace(/(?<![A-Z])([A-Z]{1,2})(\d+)(?![\d(])/g, (t, col, n) => colLet(colNum(col) + salto) + n);
      xml = escribir(xml, 'AD' + fila, { f: nueva }, 'AC' + fila);
    };
    for (let fila = 1; fila <= 37; fila++) {
      const c = leer(xml, 'AC' + fila);
      if (!c) continue;
      if (fila === 1) xml = escribir(xml, 'AD1', 29, 'AC1');
      else if (/<f[ >\/]/.test(c.todo)) {
        // Take the closest formula in the row and shift it to AD.
        let col = 29, f = c.f;
        while (f === null && col > 2) f = (leer(xml, colLet(--col) + fila) || { f: null }).f;
        escribirDesplazada(fila, f, 30 - col);
      } else xml = escribir(xml, 'AD' + fila, null);
    }
    return xml.replace(/<dimension ref="[^"]*"\/>/, '');
  }

  // Fixes for the broken formulas in the 2026 file.
  function corregir(hojasXml) {
    const cambiar = (hoja, ref, fn) => {
      const c = leer(hojasXml[hoja], ref);
      if (!c || c.f === null) return;
      const f = fn(c.f);
      if (f !== c.f) hojasXml[hoja] = escribir(hojasXml[hoja], ref, { f });
    };
    cambiar('CJUN', 'E5', f => f.replace('#REF!', 'JUN!O13:U13'));
    for (let r = 2; r <= 7; r++) cambiar('CAUG', 'D' + r, f => {
      const g = f.replace(/AUG!C(\d+):/, 'AUG!D$1:');
      return g !== f && (r === 2 || r === 7) ? g.replace(/\*7\)/, '*6)') : g;
    });
    cambiar('CSEPT', 'G3', f => f.replace('SEPT!AA9', 'SEPT!AB9'));
    for (const r of [2, 3]) cambiar('COCT', 'F' + r, f => f.replace(`OCT!L${r + 6}:`, `OCT!S${r + 6}:`));
    cambiar('CDEC', 'F4', f => f.replace('DEC!W12:AC12', 'DEC!U12:AA12'));
    cambiar('MAIN C', 'E5', f => f === '(60*22)-1057' ? 'SUM(MAR!B13:AF13)-(60*22)' : f);
  }

  // Another year: weeks fall on different days, so their formulas are rewritten.
  const desplazar = (f, salto) => f.replace(/(?<![A-Z$])([A-Z]{1,2})(\d+)(?![\d(])/g, (t, col, n) => colLet(colNum(col) + salto) + n);

  // Turns the shared formulas of a row into one formula per cell, so single cells can be changed safely.
  function descompartir(xml, fila) {
    const fr = xml.match(new RegExp(`<row r="${fila}"[^>]*?>[\\s\\S]*?</row>`));
    if (!fr) return xml;
    const celdas = fr[0].match(/<c r="[A-Z]+\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || [], maestras = {};
    for (const c of celdas) {
      const m = c.match(/<f t="shared"[^>]*si="(\d+)"[^>]*>([\s\S]*?)<\/f>/);
      if (m) maestras[m[1]] = { col: colNum(c.match(/r="([A-Z]+)/)[1]), f: unesc(m[2]) };
    }
    for (const c of celdas) {
      const m = c.match(/<f t="shared"[^>]*?si="(\d+)"/);
      if (!m) continue;
      const col = c.match(/r="([A-Z]+)/)[1], base = maestras[m[1]];
      xml = escribir(xml, col + fila, { f: desplazar(base.f, colNum(col) - base.col) });
    }
    return xml;
  }

  // Activities you added go in rows 39+ of each month, and totals and accomplishment include them.
  function actividadesPropias(hojasXml, anio, lista, porFecha) {
    const fijas = new Set(C.BASE.map(a => a.k));
    for (let m = 0; m < 12; m++) {
      const mes = C.MESES[m], n = C.diasDelMes(anio, m);
      const fechas = Array.from({ length: n }, (_, i) => C.iso(anio, m, i + 1));
      const porDia = fechas.map(f => C.activasEn(lista, f, porFecha[f]?.actividades));
      if (porDia.every(d => d.length === fijas.size && d.every(a => fijas.has(a.k)))) continue;
      const propias = lista.filter(a => !fijas.has(a.k) && porDia.some(d => d.includes(a)));
      let xml = descompartir(descompartir(hojasXml[mes], 5), 7);
      const fin = 38 + propias.length;
      propias.forEach((a, i) => {
        const r = 39 + i;
        xml = escribir(xml, 'A' + r, { texto: a.n.toUpperCase() }, 'A8');
        fechas.forEach((f, d) => {
          const v = porFecha[f]?.actividades?.[a.k], num = C.evaluar(v);
          xml = escribir(xml, colLet(d + 2) + r, num === null || Number.isNaN(num) ? null : num, 'B8');
        });
      });
      porDia.forEach((delDia, d) => {
        const c = colLet(d + 2), extra = `${c}39:${c}${fin}`, hay = propias.length > 0;
        if (hay) xml = escribir(xml, c + 5, { f: `SUM(${c}8:${c}24)+SUM(${extra})` });
        const hechas = `COUNTIF(${c}8:${c}24,">0")` + (hay ? `+COUNTIF(${extra},">0")` : '');
        const ceros = `COUNTIF(${c}8:${c}24,"0")` + (hay ? `-COUNTIF(${extra},"0")` : '');
        xml = escribir(xml, c + 7, { f: `(${hechas})/(${delDia.length}-${ceros})` });
      });
      xml = xml.replace(/<dimension ref="[^"]*"\/>/, '');
      hojasXml[mes] = xml;
      if (propias.length && hojasXml.RESUME) {
        hojasXml.RESUME = escribir(descompartir(hojasXml.RESUME, 2), colLet(m + 2) + 2, { f: `SUM(${mes}!B5:${colLet(n + 1)}5)` });
      }
    }
  }

  function rehacerSemanas(hojasXml, anio, metas, lista) {
    const FILA = { meditation: 8, workout: 9, learning: 12, chinese: 13, trading: 14, reading: 15 };
    for (let m = 0; m < 12; m++) {
      const hoja = C.SEMANAS[m], max = m < 3 ? 4 : 5, sem = C.semanas(anio, m, max);
      metas.forEach(([k, meta, finde], i) => {
        const r = i + 2, semanal = meta * (finde ? 7 : 5);
        // Goal columns: the first three weekly sheets and MAIN C show the weekly goal, the rest the daily one.
        hojasXml[hoja] = escribir(hojasXml[hoja], 'B' + r, m < 3 ? semanal : meta);
        hojasXml['MAIN C'] = escribir(hojasXml['MAIN C'], 'B' + r, semanal);
        for (let w = 0; w < max; w++) {
          let cont = 0;
          if (sem[w]) {
            const [a, b] = sem[w];
            cont = { f: `SUM(${C.MESES[m]}!${colLet(a + 1)}${FILA[k]}:${colLet(b + 1)}${FILA[k]})-(${meta}*${C.diasMeta(anio, m, a, b, finde, lista.find(x => x.k === k))})` };
          }
          hojasXml[hoja] = escribir(hojasXml[hoja], colLet(3 + w) + r, cont);
        }
        hojasXml['MAIN C'] = escribir(hojasXml['MAIN C'], colLet(3 + m) + r, { f: `${hoja}!${m < 3 ? 'G' : 'H'}${r}` });
      });
    }
  }

  // ---------- CL sheet (classes): A student, B month, C day, D status, E classroom rent, F price ----------
  async function textos(zip) {
    const f = zip.file('xl/sharedStrings.xml');
    if (!f) return [];
    return ((await f.async('string')).match(/<si>[\s\S]*?<\/si>|<si\/>/g) || []).map(si => unesc((si.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')));
  }
  // All cells A to F that hold something, read in one pass.
  function celdasCL(xml, ss) {
    const out = {};
    for (const m of xml.matchAll(/<c r="([A-F])(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const [, col, fila, at, cuerpo = ''] = m;
      const v = cuerpo.match(/<v>([\s\S]*?)<\/v>/), t = cuerpo.match(/<t[^>]*>([\s\S]*?)<\/t>/);
      const valor = / t="s"/.test(at) && v ? ss[+v[1]] : t ? unesc(t[1]) : v ? (/ t="str"/.test(at) ? unesc(v[1]) : Number(v[1])) : null;
      if (+fila > 1 && valor !== null && valor !== '') (out[fila] = out[fila] || {})[col] = valor;
    }
    return out;
  }
  async function importarClases(JSZip, bytes, anio) {
    const zip = await JSZip.loadAsync(bytes), hojas = await mapaHojas(zip);
    if (!hojas.CL) throw new Error('There is no CL sheet in your file.');
    const filas = celdasCL(await zip.file(hojas.CL).async('string'), await textos(zip)), out = [];
    for (const [fila, f] of Object.entries(filas)) {
      const m = Number(f.B), d = Number(f.C);
      if (!f.A || !(m >= 1 && m <= 12) || !(d >= 1 && d <= C.diasDelMes(anio, m - 1))) continue;
      out.push({ date: C.iso(anio, m - 1, d), student: String(f.A).trim(), status: f.D === 'Paid' ? 'Paid' : 'Pending', rent: Number(f.E) || 0, price: Number(f.F) || 0, pos: +fila });
    }
    return out;
  }
  // Only changed cells are rewritten, so your formulas and formats stay where nothing changed.
  async function rellenarClases(zip, xml, anio, clases) {
    const antes = celdasCL(xml, await textos(zip));
    const delAnio = clases.filter(c => c.date.startsWith(anio + '-'))
      .sort((a, b) => (a.pos ?? 1e9) - (b.pos ?? 1e9) || a.date.localeCompare(b.date));
    let cambios = 0;
    delAnio.forEach((c, i) => {
      const r = i + 2, [, m, d] = c.date.split('-').map(Number);
      const nueva = { A: c.student, B: m, C: d, D: c.status, E: Number(c.rent), F: Number(c.price) };
      for (const [col, v] of Object.entries(nueva)) {
        const viejo = antes[r]?.[col];
        const igual = typeof v === 'number' ? viejo !== undefined && Math.abs(Number(viejo) - v) < 1e-4 : String(viejo ?? '').trim() === v;
        if (igual) continue;
        xml = escribir(xml, col + r, typeof v === 'number' ? v : { texto: v }, col + 2);
        cambios++;
      }
    });
    for (const [fila, f] of Object.entries(antes)) {
      if (+fila < delAnio.length + 2) continue;
      for (const col of Object.keys(f)) { xml = escribir(xml, col + fila, null); cambios++; }
    }
    if (!cambios) return xml;
    // A saved filter would hide rows that changed, so the table is shown complete.
    for (const t of zip.file(/^xl\/tables\/.*\.xml$/)) {
      const tabla = await t.async('string');
      if (tabla.includes('name="Val Rent"')) zip.file(t.name, tabla.replace(/<filterColumn[\s\S]*?<\/filterColumn>/g, ''));
    }
    return xml.replace(/(<row [^>]*?) hidden="(?:1|true)"/g, '$1');
  }

  async function exportar(JSZip, plantilla, anioPlantilla, anio, dias, metas = C.METAS, lista = C.BASE, clases = null) {
    const zip = await JSZip.loadAsync(plantilla), hojas = await mapaHojas(zip);
    const porFecha = Object.fromEntries(dias.map(d => [d.fecha, d]));
    const nombres = Object.keys(hojas), xml = {};
    for (const n of nombres) xml[n] = await zip.file(hojas[n]).async('string');
    if (clases && clases.length && xml.CL) xml.CL = await rellenarClases(zip, xml.CL, anio, clases);
    for (let m = 0; m < 12; m++) {
      const n = C.MESES[m];
      if (m === 1 && C.diasDelMes(anio, 1) === 29 && !leer(xml[n], 'AD4')) {
        xml[n] = agregarDia29(xml[n]);
        for (const h of nombres) xml[h] = xml[h].replace(/(FEB!B(\d+):)AC(?=\d)/g, '$1AD');
      }
      xml[n] = rellenarMes(xml[n], anio, m, porFecha);
    }
    if (anio === anioPlantilla) corregir(xml); else rehacerSemanas(xml, anio, metas, lista);
    actividadesPropias(xml, anio, lista, porFecha);
    for (const n of nombres) {
      // Drop cached results so Google Sheets recalculates everything.
      const limpio = xml[n].replace(/<c ([^>]*?)>(<f[^>]*?(?:\/>|>[\s\S]*?<\/f>))<v>[\s\S]*?<\/v><\/c>/g,
        (t, at, f) => `<c ${at.replace(/ t="\w+"/, '')}>${f}</c>`);
      zip.file(hojas[n], limpio);
    }
    let wb = await zip.file('xl/workbook.xml').async('string');
    wb = /<calcPr/.test(wb) ? wb.replace(/<calcPr/, '<calcPr fullCalcOnLoad="1"') : wb.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
    zip.file('xl/workbook.xml', wb);
    return zip.generateAsync({ type: typeof Blob !== 'undefined' && typeof window !== 'undefined' ? 'blob' : 'nodebuffer', compression: 'DEFLATE' });
  }

  const api = { importar, importarClases, exportar, leer, escribir, mapaHojas, colLet };
  if (typeof module !== 'undefined') module.exports = api; else root.Excel = api;
})(this);
