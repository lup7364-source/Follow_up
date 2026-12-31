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
      : typeof contenido === 'number' ? `<c ${at}><v>${contenido}</v></c>`
      : `<c ${at}><f>${esc(contenido.f)}</f></c>`;
    if (actual) return xml.replace(actual.todo, () => nueva);
    if (contenido === null) return xml;
    const [, col, fila] = ref.match(/^([A-Z]+)(\d+)$/);
    const reFila = new RegExp(`<row r="${fila}"([^>]*?)(?:/>|>([\\s\\S]*?)</row>)`);
    const m = xml.match(reFila);
    if (!m) throw new Error('Missing row ' + fila);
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
  function rehacerSemanas(hojasXml, anio, metas) {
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
            cont = { f: `SUM(${C.MESES[m]}!${colLet(a + 1)}${FILA[k]}:${colLet(b + 1)}${FILA[k]})-(${meta}*${C.diasMeta(anio, m, a, b, finde)})` };
          }
          hojasXml[hoja] = escribir(hojasXml[hoja], colLet(3 + w) + r, cont);
        }
        hojasXml['MAIN C'] = escribir(hojasXml['MAIN C'], colLet(3 + m) + r, { f: `${hoja}!${m < 3 ? 'G' : 'H'}${r}` });
      });
    }
  }

  async function exportar(JSZip, plantilla, anioPlantilla, anio, dias, metas = C.METAS) {
    const zip = await JSZip.loadAsync(plantilla), hojas = await mapaHojas(zip);
    const porFecha = Object.fromEntries(dias.map(d => [d.fecha, d]));
    const nombres = Object.keys(hojas), xml = {};
    for (const n of nombres) xml[n] = await zip.file(hojas[n]).async('string');
    for (let m = 0; m < 12; m++) {
      const n = C.MESES[m];
      if (m === 1 && C.diasDelMes(anio, 1) === 29 && !leer(xml[n], 'AD4')) {
        xml[n] = agregarDia29(xml[n]);
        for (const h of nombres) xml[h] = xml[h].replace(/(FEB!B(\d+):)AC(?=\d)/g, '$1AD');
      }
      xml[n] = rellenarMes(xml[n], anio, m, porFecha);
    }
    if (anio === anioPlantilla) corregir(xml); else rehacerSemanas(xml, anio, metas);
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

  const api = { importar, exportar, leer, escribir, mapaHojas, colLet };
  if (typeof module !== 'undefined') module.exports = api; else root.Excel = api;
})(this);
