(function () {
  const C = window.Core, $ = s => document.querySelector(s), vista = $('#vista');
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hoy = () => { const d = new Date(); return C.iso(d.getFullYear(), d.getMonth(), d.getDate()); };
  let lista = C.BASE, objetivos = {}, editando = false, sb, uid, actual = 'dia', fecha = hoy(), datos = {}, anioCargado = null, reloj, enviando = null;

  // Activities and goals live in your Supabase user profile, so every device sees the same ones.
  function leerAjustes(meta) {
    lista = meta?.activities?.length ? meta.activities : C.BASE;
    objetivos = Object.fromEntries(C.METAS.map(([k, min, daily]) => [k, { min, daily }]));
    Object.assign(objetivos, meta?.goals || {});
  }
  const meta = k => objetivos[k]?.min || 0;
  const cadaDia = k => !!objetivos[k]?.daily;
  const conMeta = () => new Map(lista.filter(x => meta(x.k)).map(x => [x.k, cadaDia(x.k)]));
  const calc = dia => C.calcular(dia, lista, conMeta());
  const estado = t => { $('#estado').textContent = t; };
  const clavePend = () => 'pendientes_' + uid;
  const pendientes = () => { try { return JSON.parse(localStorage.getItem(clavePend())) || {}; } catch (e) { return {}; } };
  const guardarPend = p => { try { localStorage.setItem(clavePend(), JSON.stringify(p)); } catch (e) { /* no local storage */ } };
  const memoria = {}; // copy of unsent changes, in case the browser blocks localStorage

  async function cargarAnio(a, forzar) {
    if (anioCargado === a && !forzar) return;
    const { data, error } = await sb.from('dias').select('fecha,despertar,acostarse,actividades').gte('fecha', a + '-01-01').lte('fecha', a + '-12-31').order('fecha').limit(400);
    if (error) throw error;
    datos = {};
    for (const f of data) datos[f.fecha] = f;
    for (const [k, v] of Object.entries({ ...pendientes(), ...memoria })) if (k.startsWith(a + '-')) datos[k] = v;
    anioCargado = a;
  }

  function cambiar(dia) {
    datos[dia.fecha] = dia; memoria[dia.fecha] = dia;
    const p = pendientes(); p[dia.fecha] = dia; guardarPend(p);
    estado('Saving…');
    clearTimeout(reloj); reloj = setTimeout(enviar, 700);
  }
  async function enviar() {
    if (enviando) { await enviando; return enviar(); }
    const p = { ...pendientes(), ...memoria }, filas = Object.values(p);
    if (!filas.length) return true;
    enviando = (async () => {
      const { error } = await sb.from('dias').upsert(filas.map(f => ({ user_id: uid, fecha: f.fecha, despertar: f.despertar, acostarse: f.acostarse, actividades: f.actividades })), { onConflict: 'user_id,fecha' });
      if (error) { estado('Not saved, will retry'); return false; }
      const q = pendientes();
      for (const f of filas) {
        const s = JSON.stringify(f);
        if (JSON.stringify(q[f.fecha]) === s) delete q[f.fecha];
        if (JSON.stringify(memoria[f.fecha]) === s) delete memoria[f.fecha];
      }
      guardarPend(q); estado('Saved ✓'); return true;
    })();
    try { return await enviando; } finally { enviando = null; }
  }

  const pct = v => v === null ? '—' : Math.round(v * 100) + '%';
  const color = (v, alto, bajo) => v === null ? '' : v > alto ? 'g' : v >= bajo ? 'y' : 'r';
  const partes = f => f.split('-').map((n, i) => i === 1 ? n - 1 : +n);
  const nombreMes = m => new Date(2000, m, 1).toLocaleDateString('en-US', { month: 'long' });
  const moverFecha = n => { const [a, m, d] = partes(fecha); const x = new Date(Date.UTC(a, m, d + n)); fecha = x.toISOString().slice(0, 10); };

  const barra = (v, max) => `<div class="barra ${v >= max ? 'ok' : ''}"><i style="width:${Math.min(100, Math.max(0, (v || 0) / max * 100))}%"></i></div>`;
  // Daily targets panel, with the same colour thresholds as your sheet.
  function resumen(dia) {
    const r = calc(dia);
    const estadoDia = !r.total ? ['', 'No entries yet'] : r.productividad > .6 && r.cumplimiento > .7 ? ['g', 'Target reached'] : ['y', 'In progress'];
    const obj = (t, texto, v, max) => `<div class="obj"><div class="t"><span>${t}</span><b>${texto}</b></div>${barra(v, max)}</div>`;
    return `<div class="cabeza"><div><div class="cifra">${r.productividad === null ? '--%' : pct(r.productividad)}</div><small>Productivity</small></div><span class="pill ${estadoDia[0]}">${estadoDia[1]}</span></div>
      ${obj('Productivity, target 60%', pct(r.productividad), r.productividad, .6)}
      ${obj('Accomplishment, target 70%', pct(r.cumplimiento), r.cumplimiento, .7)}
      ${obj('Minutes used, target 600', Math.round(r.total * 100) / 100, r.total, 600)}`;
  }

  const despiertoTexto = dia => { const t = calc(dia).despierto; return t === null ? '--' : `${Math.floor(t / 60)}h ${t % 60}m`; };
  // Shows the result under the name when the field holds a sum such as 30+15.
  const total = v => { const n = C.evaluar(v); return typeof v === 'string' && /[+*\/-]/.test(v) && !Number.isNaN(n) ? `Total ${Math.round(n * 100) / 100} min` : ''; };
  function vistaDia() {
    const dia = JSON.parse(JSON.stringify(datos[fecha] || { fecha, despertar: null, acostarse: null, actividades: {} }));
    const delDia = C.activasEn(lista, fecha, dia.actividades);
    vista.innerHTML = `<div class="fila fecha"><button id="ant" aria-label="Previous day">‹</button><input type="date" id="f" value="${fecha}"><button id="sig" aria-label="Next day">›</button></div>
      <div class="dos"><div><div class="card" id="kpis">${resumen(dia)}</div>
      <div class="card horas"><div><label for="despertar">Wake up</label><input type="time" id="despertar" value="${esc(dia.despertar)}"></div>
        <div><label for="acostarse">Go to bed</label><input type="time" id="acostarse" value="${esc(dia.acostarse)}"></div>
        <div class="despierto"><span>Total time awake</span><b id="awake">${despiertoTexto(dia)}</b></div></div></div>
      <div class="card"><h2>Activities</h2>${delDia.map(({ k, n }) => `<div class="act"><label for="a_${k}">${esc(n)}${meta(k) ? `<small>Goal ${meta(k)} min, ${cadaDia(k) ? 'every day' : C.opcional(conMeta(), k, fecha) ? 'weekdays. Optional today' : 'weekdays'}</small><span id="p_${k}">${barra(C.evaluar(dia.actividades[k]), meta(k))}</span>` : ''}<em id="t_${k}">${total(dia.actividades[k])}</em></label>
        <input id="a_${k}" data-k="${k}" inputmode="decimal" autocomplete="off" placeholder="min" value="${esc(dia.actividades[k])}">
        <button class="mas" data-mas="${k}" aria-label="Add minutes to ${esc(n)}" aria-expanded="false">+</button>
        ${meta(k) ? '<span></span>' : `<button data-na="${k}" class="${C.evaluar(dia.actividades[k]) === 0 ? 'on' : ''}" title="Not applicable today">N/A</button>`}
        <div class="sumar" id="r_${k}" hidden><input id="s_${k}" inputmode="decimal" autocomplete="off" placeholder="Minutes to add" aria-label="Minutes to add to ${esc(n)}"><button class="pri" data-sumar="${k}">Add</button></div></div>`).join('')}
        <p class="nota">Minutes. Tap + to add more time to what you already have. Activities with a goal count on their days; on weekends, Mon to Fri goals only count if you do them, and their minutes add to the week. For the others, N/A saves a 0, which is left out of accomplishment.</p>
        <button id="resto">Mark empty ones as N/A</button></div></div>`;
    const refrescar = () => { delDia.forEach(({ k }) => { $('#t_' + k).textContent = total(dia.actividades[k]); }); $('#kpis').innerHTML = resumen(dia); $('#awake').textContent = despiertoTexto(dia); delDia.forEach(({ k }) => { if (meta(k)) $('#p_' + k).innerHTML = barra(C.evaluar(dia.actividades[k]), meta(k)); }); vista.querySelectorAll('[data-na]').forEach(b => b.classList.toggle('on', C.evaluar(dia.actividades[b.dataset.na]) === 0)); };
    const poner = (k, v) => { if (v === '') delete dia.actividades[k]; else dia.actividades[k] = v; };
    const teclado = e => {
      const i = e.target;
      if (i.id === 'despertar' || i.id === 'acostarse') dia[i.id] = i.value || null;
      else if (i.dataset.k) {
        const v = i.value.trim(), n = C.evaluar(v);
        i.classList.toggle('mal', Number.isNaN(n) || n < 0);
        if (Number.isNaN(n) || n < 0) return;
        poner(i.dataset.k, v === '' ? '' : /^\d+([.,]\d+)?$/.test(v) ? n : v);
      } else return;
      cambiar(dia); refrescar();
    };
    vista.querySelectorAll('#despertar, #acostarse, input[data-k]').forEach(i => i.addEventListener('input', teclado));
    vista.querySelectorAll('[data-na]').forEach(b => b.onclick = () => {
      const k = b.dataset.na, on = C.evaluar(dia.actividades[k]) === 0;
      poner(k, on ? '' : 0); $('#a_' + k).value = on ? '' : 0; $('#a_' + k).classList.remove('mal'); cambiar(dia); refrescar();
    });
    const sumar = k => {
      const campo = $('#s_' + k), extra = campo.value.trim().replace(/,/g, '.').replace(/^\+/, ''), n = C.evaluar(extra);
      if (!(n > 0)) { campo.classList.add('mal'); campo.focus(); return; }
      const antes = dia.actividades[k];
      const nuevo = C.evaluar(antes) > 0 ? `${antes}+${extra}` : /^\d+(\.\d+)?$/.test(extra) ? n : extra;
      poner(k, nuevo); $('#a_' + k).value = nuevo; $('#a_' + k).classList.remove('mal');
      campo.value = ''; campo.classList.remove('mal'); abrir(k, false); cambiar(dia); refrescar();
    };
    const abrir = (k, si) => { $('#r_' + k).hidden = !si; vista.querySelector(`[data-mas="${k}"]`).setAttribute('aria-expanded', si); };
    vista.querySelectorAll('[data-mas]').forEach(b => b.onclick = () => {
      const k = b.dataset.mas;
      if ($('#r_' + k).hidden) { abrir(k, true); $('#s_' + k).focus(); }
      else if ($('#s_' + k).value.trim()) sumar(k);
      else abrir(k, false);
    });
    vista.querySelectorAll('[data-sumar]').forEach(b => {
      b.onclick = () => sumar(b.dataset.sumar);
      $('#s_' + b.dataset.sumar).onkeydown = e => { if (e.key === 'Enter') sumar(b.dataset.sumar); };
    });
    $('#resto').onclick = () => {
      for (const { k } of delDia) if (!meta(k) && dia.actividades[k] === undefined) { dia.actividades[k] = 0; $('#a_' + k).value = 0; }
      cambiar(dia); refrescar();
    };
    $('#f').onchange = e => { if (e.target.value) { fecha = e.target.value; pintar(); } };
    $('#ant').onclick = () => { moverFecha(-1); pintar(); };
    $('#sig').onclick = () => { moverFecha(1); pintar(); };
  }

  const selectorMes = () => { const [a, m] = partes(fecha); return `<div class="fila fecha"><button id="ant" aria-label="Previous month">‹</button><b>${nombreMes(m)} ${a}</b><button id="sig" aria-label="Next month">›</button></div>`; };
  function botonesPeriodo(paso) {
    for (const [id, s] of [['#ant', -1], ['#sig', 1]]) $(id).onclick = () => {
      const [a, m] = partes(fecha); const x = new Date(Date.UTC(a, m + s * paso, 1)); fecha = x.toISOString().slice(0, 10); pintar();
    };
  }

  function vistaMes() {
    const [a, m] = partes(fecha), n = C.diasDelMes(a, m);
    const dias = Array.from({ length: n }, (_, i) => datos[C.iso(a, m, i + 1)]);
    const res = dias.map(d => d ? calc(d) : null);
    const delMes = lista.filter(x => dias.some((d, i) => C.activasEn([x], C.iso(a, m, i + 1), d?.actividades).length));
    const fila = (t, f, cls) => `<tr><td>${t}</td>${dias.map((d, i) => `<td class="${d && cls ? cls(res[i]) : ''}">${d ? esc(f(d, res[i])) : ''}</td>`).join('')}</tr>`;
    vista.innerHTML = selectorMes() + `<div class="card scroll"><table><thead><tr><th></th>${dias.map((_, i) => `<th><a href="#" data-d="${i + 1}" style="color:inherit">${i + 1}</a></th>`).join('')}</tr></thead><tbody>
      ${fila('Wake up', d => d.despertar || '')}${fila('Go to bed', d => d.acostarse || '')}
      ${fila('Time awake', (d, r) => r.despierto ?? '')}
      ${fila('Time used', (d, r) => Math.round(r.total * 100) / 100, r => color(r.total, 599, 500))}
      ${fila('Productivity', (d, r) => pct(r.productividad), r => color(r.productividad, .6, .5))}
      ${fila('Accomplishment', (d, r) => pct(r.cumplimiento), r => color(r.cumplimiento, .7, .6))}
      ${delMes.map(({ k, n }) => fila(esc(n), d => { const v = C.evaluar(d.actividades[k]); return v === null ? '' : Math.round(v * 100) / 100; })).join('')}
    </tbody></table></div><p class="nota">Tap a day number to edit it.</p>`;
    botonesPeriodo(1);
    vista.querySelectorAll('[data-d]').forEach(e => e.onclick = ev => { ev.preventDefault(); fecha = C.iso(a, m, +e.dataset.d); ir('dia'); });
  }

  function vistaMetas() {
    const [a, m] = partes(fecha), sem = C.semanas(a, m, m < 3 ? 4 : 5), ultimo = C.diasDelMes(a, m);
    const redondo = v => Math.round(v * 100) / 100;
    const filas = lista.filter(x => meta(x.k) && C.diasMeta(a, m, 1, ultimo, cadaDia(x.k), x)).map(x => {
      const min = meta(x.k), finde = cadaDia(x.k);
      let hecho = 0;
      const difs = sem.map(([i, f]) => {
        let s = 0; for (let d = i; d <= f; d++) s += C.evaluar(datos[C.iso(a, m, d)]?.actividades[x.k]) || 0;
        hecho += s;
        return redondo(s - min * C.diasMeta(a, m, i, f, finde, x));
      });
      const dias = C.diasMeta(a, m, 1, ultimo, finde, x), total = min * dias;
      return `<tr><td>${esc(x.n)}</td><td>${dias}</td><td>${total}</td><td>${redondo(hecho)}</td>${[...difs, redondo(hecho - total)].map(v => `<td class="${v >= 0 ? 'g' : 'r'}">${v}</td>`).join('')}</tr>`;
    });
    vista.innerHTML = selectorMes() + `<div class="fila herramientas"><button id="editar" aria-expanded="${editando}" aria-controls="editor">${editando ? 'Close editor' : 'Edit goals and activities'}</button></div>
      <div id="editor">${editando ? editor() : ''}</div>
      <div class="card scroll"><table><thead><tr><th>Activity</th><th>Days</th><th>Month goal</th><th>Done</th>${sem.map(([i, f], w) => `<th>W${w + 1}<br><small>${i}–${f}</small></th>`).join('')}<th>Balance</th></tr></thead><tbody>${filas.join('')}</tbody></table></div>
      <p class="nota">Minutes ahead (green) or missing (red). Minutes done on Saturdays or Sundays also count towards Mon to Fri goals. Weeks that are not over yet show as negative.</p>`;
    botonesPeriodo(1);
    $('#editar').onclick = () => { editando = !editando; vistaMetas(); };
    if (editando) activarEditor();
  }

  const opciones = cada => `<option value="1" ${cada ? 'selected' : ''}>Every day (7)</option><option value="0" ${cada ? '' : 'selected'}>Mon to Fri (5)</option>`;
  const vigente = x => C.activa(x, hoy());
  function editor() {
    const quitadas = lista.filter(x => !vigente(x));
    return `<form class="card" id="goals"><h2>Goals and activities</h2>${lista.filter(vigente).map(x => `<div class="meta" data-k="${x.k}"><label for="m_${x.k}">${esc(x.n)}</label>
        <input id="m_${x.k}" type="number" min="0" max="1440" value="${meta(x.k) || ''}" placeholder="none" aria-label="${esc(x.n)}, goal in minutes per day">
        <select id="d_${x.k}" aria-label="${esc(x.n)}, days per week">${opciones(cadaDia(x.k))}</select>
        <button type="button" class="quitar" data-quitar="${x.k}">Remove</button></div>`).join('')}
      <p class="nota">Goals are minutes per day; leave one empty for no goal. New goals also apply to past months on this page.</p>
      <button class="pri">Save goals</button> <span class="nota" id="gmsg" role="status"></span></form>
    <form class="card" id="nueva"><h2>Add an activity</h2><div class="meta"><input id="nn" maxlength="40" required placeholder="Activity name" aria-label="Activity name">
        <input id="nm" type="number" min="0" max="1440" placeholder="none" aria-label="Goal in minutes per day"><select id="nd" aria-label="Days per week">${opciones(false)}</select><button class="pri">Add</button></div>
      <p class="nota">It counts from today. Earlier days keep their productivity and accomplishment.</p></form>
    ${quitadas.length ? `<div class="card"><h2>Removed activities</h2>${quitadas.map(x => `<div class="meta"><span>${esc(x.n)}</span><button type="button" data-volver="${x.k}">Restore</button></div>`).join('')}</div>` : ''}`;
  }

  function leerFormulario() {
    const goals = { ...objetivos };
    vista.querySelectorAll('#goals [data-k]').forEach(f => { const k = f.dataset.k; goals[k] = { min: +$('#m_' + k).value || 0, daily: $('#d_' + k).value === '1' }; });
    return goals;
  }
  async function guardarAjustes(activities, goals, aviso) {
    const msg = $('#gmsg'); msg.textContent = 'Saving…';
    const { error } = await sb.auth.updateUser({ data: { activities, goals } });
    if (error) { msg.textContent = 'Not saved: ' + error.message; return; }
    leerAjustes({ activities, goals }); vistaMetas(); $('#gmsg').textContent = aviso;
  }
  const copia = () => JSON.parse(JSON.stringify(lista));
  function activarEditor() {
    $('#goals').onsubmit = e => { e.preventDefault(); guardarAjustes(copia(), leerFormulario(), 'Goals saved ✓'); };
    vista.querySelectorAll('[data-quitar]').forEach(b => b.onclick = () => {
      const l = copia(), x = l.find(y => y.k === b.dataset.quitar);
      if (!confirm(`Remove "${x.n}" from today on? Earlier days keep it.`)) return;
      const ultimo = x.p[x.p.length - 1];
      if (ultimo[0] === hoy()) x.p.pop(); else ultimo[1] = hoy();
      guardarAjustes(l, leerFormulario(), 'Activity removed ✓');
    });
    vista.querySelectorAll('[data-volver]').forEach(b => b.onclick = () => {
      const l = copia(), x = l.find(y => y.k === b.dataset.volver), ultimo = x.p[x.p.length - 1];
      if (ultimo && ultimo[1] === hoy()) ultimo[1] = null; else x.p.push([hoy(), null]);
      guardarAjustes(l, leerFormulario(), 'Activity restored ✓');
    });
    $('#nueva').onsubmit = e => {
      e.preventDefault();
      const n = $('#nn').value.trim(); if (!n) return;
      const l = copia();
      if (l.some(x => x.n.toLowerCase() === n.toLowerCase())) { $('#gmsg').textContent = `"${n}" already exists. If you removed it, use Restore.`; return; }
      const k = 'x' + Date.now().toString(36);
      l.push({ k, n, p: [[hoy(), null]] });
      guardarAjustes(l, { ...leerFormulario(), [k]: { min: +$('#nm').value || 0, daily: $('#nd').value === '1' } }, 'Activity added ✓');
    };
  }

  function vistaAnio() {
    const [a] = partes(fecha);
    const suma = Array.from({ length: 12 }, () => ({}));
    let dias = 0, prod = 0, cump = 0, np = 0;
    for (const d of Object.values(datos)) {
      const [, m] = partes(d.fecha), r = calc(d);
      suma[m].total = (suma[m].total || 0) + r.total;
      for (const { k } of lista) suma[m][k] = (suma[m][k] || 0) + (C.evaluar(d.actividades[k]) || 0);
      if (r.total > 0) { dias++; cump += r.cumplimiento || 0; if (r.productividad !== null) { prod += r.productividad; np++; } }
    }
    const grafico = (k, t) => {
      const v = suma.map(s => s[k] || 0), max = Math.max(...v, 1), tot = v.reduce((x, y) => x + y, 0);
      return `<div class="card"><h2>${t} <span class="nota">${Math.round(tot / 60)} h</span></h2><div class="barras">${v.map((x, i) => `<div title="${nombreMes(i)}: ${Math.round(x)} min"><i style="height:${x / max * 70}px"></i>${nombreMes(i).slice(0, 1).toUpperCase()}</div>`).join('')}</div></div>`;
    };
    vista.innerHTML = `<div class="fila fecha"><button id="ant" aria-label="Previous year">‹</button><b>${a}</b><button id="sig" aria-label="Next year">›</button></div>
      <div class="kpis"><div class="kpi"><b>${dias}</b><small>Days logged</small></div><div class="kpi"><b>${pct(np ? prod / np : null)}</b><small>Average productivity</small></div>
      <div class="kpi"><b>${pct(dias ? cump / dias : null)}</b><small>Average accomplishment</small></div><div class="kpi"><b>${Math.round(suma.reduce((x, s) => x + (s.total || 0), 0) / 60)}</b><small>Total hours</small></div></div>
      <div class="graficos">${grafico('total', 'Total time used')}${lista.filter(x => x.p.some(([d, h]) => (!d || d <= a + '-12-31') && (!h || h > a + '-01-01')) || suma.some(s => s[x.k])).map(x => grafico(x.k, esc(x.n))).join('')}</div>`;
    botonesPeriodo(12);
  }

  // ---------- Data: import and download ----------
  async function buscarPlantilla() {
    const { data, error } = await sb.storage.from('plantillas').list(uid);
    if (error) throw error;
    const f = data.find(x => /^plantilla-\d{4}\.xlsx$/.test(x.name));
    return f ? { nombre: f.name, anio: +f.name.match(/\d{4}/)[0] } : null;
  }
  function vistaDatos() {
    const [a] = partes(fecha);
    vista.innerHTML = `<div class="card"><h2>Download for Google Sheets</h2><p class="nota">Your original file filled with the data of the chosen year.</p>
        <div class="fila"><label for="ae">Year</label><input id="ae" type="number" value="${a}" style="width:100px"><button class="pri" id="exp">Download .xlsx</button></div></div>
      <div class="card"><h2>Import your Excel (only once)</h2><p class="nota">Loads your history and keeps the file as a private template for downloads.</p>
        <div class="fila"><label for="ai">Data year</label><input id="ai" type="number" value="2026" style="width:100px"><input id="arch" type="file" accept=".xlsx"></div></div>
      <div class="card"><button id="salir">Sign out</button></div><p class="nota" id="msg" role="status"></p>`;
    const msg = t => { const e = $('#msg'); if (e) e.textContent = t; };
    $('#arch').onchange = async e => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const anio = +$('#ai').value; msg('Reading…');
        const bytes = await file.arrayBuffer(), dias = await window.Excel.importar(JSZip, bytes, anio);
        if (!confirm(`Found ${dias.length} days from ${anio}. Days that already exist here will be replaced. Import?`)) return msg('Import cancelled.');
        msg('Uploading…');
        const vieja = await buscarPlantilla();
        const nombre = `plantilla-${anio}.xlsx`;
        const up = await sb.storage.from('plantillas').upload(`${uid}/${nombre}`, file, { upsert: true });
        if (up.error) throw up.error;
        if (vieja && vieja.nombre !== nombre) await sb.storage.from('plantillas').remove([`${uid}/${vieja.nombre}`]);
        for (let i = 0; i < dias.length; i += 100) {
          const { error } = await sb.from('dias').upsert(dias.slice(i, i + 100).map(d => ({ user_id: uid, ...d })), { onConflict: 'user_id,fecha' });
          if (error) throw error;
        }
        anioCargado = null; msg(`Done: ${dias.length} days imported.`);
      } catch (err) { msg('Error: ' + err.message); } finally { e.target.value = ''; }
    };
    $('#exp').onclick = async () => {
      try {
        const anio = +$('#ae').value; msg('Preparing…');
        if (!await enviar()) throw new Error('Some changes are not saved yet. Check your connection.');
        const p = await buscarPlantilla();
        if (!p) throw new Error('Import your original Excel first (below).');
        const d = await sb.storage.from('plantillas').download(`${uid}/${p.nombre}`);
        if (d.error) throw d.error;
        await cargarAnio(anio, true);
        // If classes cannot be read, the download stops instead of keeping old ones silently.
        const clases = await window.Classes.fetchAll(sb);
        const blob = await window.Excel.exportar(JSZip, await d.data.arrayBuffer(), p.anio, anio, Object.values(datos).map(d => C.comoHoja(d, conMeta())), C.METAS.map(([k]) => [k, meta(k), cadaDia(k)]), lista, clases);
        const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `Daily Follow Up ${anio}.xlsx`; link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        msg('Downloaded. In Google Drive: New, File upload, then open it with Google Sheets.');
      } catch (err) { msg('Error: ' + err.message); }
    };
    $('#salir').onclick = async () => {
      if (!await enviar()) return msg('You have unsaved changes. Connect before signing out.');
      await sb.auth.signOut(); location.reload();
    };
  }

  function vistaClases() {
    const [a, m] = partes(fecha);
    return window.Classes.view({ sb, vista, esc, year: a, month: m, monthName: nombreMes(m).replace(/^./, x => x.toUpperCase()),
      move: s => { fecha = new Date(Date.UTC(a, m + s, 1)).toISOString().slice(0, 10); pintar(); },
      importClasses: async () => {
        const p = await buscarPlantilla();
        if (!p) throw new Error('Import your original Excel first, on the Data tab.');
        const d = await sb.storage.from('plantillas').download(`${uid}/${p.nombre}`);
        if (d.error) throw d.error;
        return window.Excel.importarClases(JSZip, await d.data.arrayBuffer(), p.anio);
      } });
  }

  function vistaObjetivos() {
    if (window.Objectives) return window.Objectives.view({ sb, vista, esc });
    vista.innerHTML = '<div class="card"><p>The 2027 tab could not load because the file objectives.js is missing or incomplete.</p><p class="nota">Add objectives.js to your GitHub repository and reload the page.</p></div>';
  }
  const VISTAS = { objetivos: vistaObjetivos, clases: vistaClases, dia: vistaDia, mes: vistaMes, metas: vistaMetas, anio: vistaAnio, datos: vistaDatos };
  async function pintar(forzar) {
    try {
      await cargarAnio(partes(fecha)[0], forzar);
      document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === actual));
      await VISTAS[actual]();
    } catch (e) {
      vista.innerHTML = `<div class="card"><p>Could not load: ${esc(e.message)}</p><p class="nota">If you have not used the page for several days, check that your Supabase project is not paused.</p><button onclick="location.reload()">Retry</button></div>`;
    }
  }
  function ir(v) { actual = v; pintar(); }

  function login() {
    vista.innerHTML = `<form class="login card"><h2>Your day, tracked like a trading account</h2><p class="nota">Sign in to log your day and see your progress.</p><input type="email" id="em" placeholder="Email" autocomplete="username" required><input type="password" id="pw" placeholder="Password" autocomplete="current-password" required><button class="pri">Sign in</button><p class="nota" id="err"></p></form>`;
    vista.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const { data, error } = await sb.auth.signInWithPassword({ email: $('#em').value, password: $('#pw').value });
      if (error) $('#err').textContent = 'Could not sign in: ' + error.message; else entrar(data.user);
    };
  }
  async function entrar(user) {
    uid = user.id; leerAjustes(user.user_metadata); $('#nav').hidden = false;
    await pintar(); enviar();
  }

  async function iniciar() {
    const c = window.CONFIG || {};
    if (!c.SUPABASE_URL || !c.SUPABASE_ANON_KEY) { vista.innerHTML = '<div class="card"><h2>Supabase is not connected</h2><p>Fill in <b>config.js</b> as described in the README.</p></div>'; return; }
    if (!window.supabase) { vista.innerHTML = '<div class="card">Could not load. Check your connection and reload.</div>'; return; }
    sb = window.supabase.createClient(c.SUPABASE_URL, c.SUPABASE_ANON_KEY);
    document.querySelectorAll('nav button').forEach(b => b.onclick = () => ir(b.dataset.v));
    const { data } = await sb.auth.getSession();
    if (data.session) entrar(data.session.user); else login();
    window.addEventListener('online', () => uid && enviar());
    // When you come back to the tab, fetch what was saved from another device.
    document.addEventListener('visibilitychange', async () => {
      if (!uid) return;
      const ok = await enviar();
      if (document.visibilityState === 'visible') { const u = await sb.auth.getUser(); if (u.data?.user) leerAjustes(u.data.user.user_metadata); }
      if (document.visibilityState === 'visible' && ok && actual !== 'datos' && !(actual === 'metas' && editando) && !(actual === 'clases' && window.Classes.busy()) && !(actual === 'objetivos' && window.Objectives?.busy())) pintar(true);
    });
  }
  iniciar();
})();
