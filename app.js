(function () {
  const C = window.Core, $ = s => document.querySelector(s), vista = $('#vista');
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hoy = () => { const d = new Date(); return C.iso(d.getFullYear(), d.getMonth(), d.getDate()); };
  let sb, uid, actual = 'dia', fecha = hoy(), datos = {}, anioCargado = null, reloj, enviando = null;

  const estado = t => { $('#estado').textContent = t; };
  const clavePend = () => 'pendientes_' + uid;
  const pendientes = () => { try { return JSON.parse(localStorage.getItem(clavePend())) || {}; } catch (e) { return {}; } };
  const guardarPend = p => { try { localStorage.setItem(clavePend(), JSON.stringify(p)); } catch (e) { /* sin almacenamiento local */ } };
  const memoria = {}; // copia de los cambios sin enviar, por si el navegador no deja usar localStorage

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
    estado('Guardando…');
    clearTimeout(reloj); reloj = setTimeout(enviar, 700);
  }
  async function enviar() {
    if (enviando) { await enviando; return enviar(); }
    const p = { ...pendientes(), ...memoria }, filas = Object.values(p);
    if (!filas.length) return true;
    enviando = (async () => {
      const { error } = await sb.from('dias').upsert(filas.map(f => ({ user_id: uid, fecha: f.fecha, despertar: f.despertar, acostarse: f.acostarse, actividades: f.actividades })), { onConflict: 'user_id,fecha' });
      if (error) { estado('Sin guardar: se reintentará'); return false; }
      const q = pendientes();
      for (const f of filas) {
        const s = JSON.stringify(f);
        if (JSON.stringify(q[f.fecha]) === s) delete q[f.fecha];
        if (JSON.stringify(memoria[f.fecha]) === s) delete memoria[f.fecha];
      }
      guardarPend(q); estado('Guardado ✓'); return true;
    })();
    try { return await enviando; } finally { enviando = null; }
  }

  const pct = v => v === null ? '—' : Math.round(v * 100) + '%';
  const color = (v, alto, bajo) => v === null ? '' : v > alto ? 'g' : v >= bajo ? 'y' : 'r';
  const partes = f => f.split('-').map((n, i) => i === 1 ? n - 1 : +n);
  const nombreMes = m => new Date(2000, m, 1).toLocaleDateString('es', { month: 'long' });
  const moverFecha = n => { const [a, m, d] = partes(fecha); const x = new Date(Date.UTC(a, m, d + n)); fecha = x.toISOString().slice(0, 10); };

  const barra = (v, max) => `<div class="barra ${v >= max ? 'ok' : ''}"><i style="width:${Math.min(100, Math.max(0, (v || 0) / max * 100))}%"></i></div>`;
  // Panel de objetivos del día, con los mismos umbrales de colores de tu hoja.
  function resumen(dia) {
    const r = C.calcular(dia);
    const d = r.despierto === null ? 'Anota tus horas para calcular' : `Despierto ${Math.floor(r.despierto / 60)}h ${r.despierto % 60}m`;
    const estadoDia = !r.total ? ['', 'Sin registrar'] : r.productividad > .6 && r.cumplimiento > .7 ? ['g', 'Objetivo cumplido'] : ['y', 'En progreso'];
    const obj = (t, texto, v, max) => `<div class="obj"><div class="t"><span>${t}</span><b>${texto}</b></div>${barra(v, max)}</div>`;
    return `<div class="cabeza"><div><div class="cifra">${r.productividad === null ? '--%' : pct(r.productividad)}</div><small>Productividad. ${d}</small></div><span class="pill ${estadoDia[0]}">${estadoDia[1]}</span></div>
      ${obj('Productividad, meta 60%', pct(r.productividad), r.productividad, .6)}
      ${obj('Cumplimiento, meta 70%', pct(r.cumplimiento), r.cumplimiento, .7)}
      ${obj('Minutos trabajados, meta 600', Math.round(r.total * 100) / 100, r.total, 600)}`;
  }

  const meta = k => (C.METAS.find(x => x[0] === k) || [])[1];
  function vistaDia() {
    const dia = JSON.parse(JSON.stringify(datos[fecha] || { fecha, despertar: null, acostarse: null, actividades: {} }));
    vista.innerHTML = `<div class="fila fecha"><button id="ant" aria-label="Día anterior">‹</button><input type="date" id="f" value="${fecha}"><button id="sig" aria-label="Día siguiente">›</button></div>
      <div class="dos"><div><div class="card" id="kpis">${resumen(dia)}</div>
      <div class="card horas"><div><label for="despertar">Wake up</label><input type="time" id="despertar" value="${esc(dia.despertar)}"></div>
        <div><label for="acostarse">Go to bed</label><input type="time" id="acostarse" value="${esc(dia.acostarse)}"></div></div></div>
      <div class="card"><h2>Actividades</h2>${C.ACTIVIDADES.map(([k, n]) => `<div class="act"><label for="a_${k}">${n}${meta(k) ? `<small>Meta ${meta(k)} min</small><span id="p_${k}">${barra(C.evaluar(dia.actividades[k]), meta(k))}</span>` : ''}</label>
        <input id="a_${k}" data-k="${k}" inputmode="decimal" autocomplete="off" placeholder="min" value="${esc(dia.actividades[k])}">
        <button data-na="${k}" class="${C.evaluar(dia.actividades[k]) === 0 ? 'on' : ''}" title="No aplica hoy">N/A</button></div>`).join('')}
        <p class="nota">Minutos. Puedes escribir sumas como 20+15. N/A guarda un 0 (no cuenta en el cumplimiento).</p>
        <button id="resto">Marcar las vacías como N/A</button></div></div>`;
    const refrescar = () => { $('#kpis').innerHTML = resumen(dia); C.METAS.forEach(([k, m]) => { $('#p_' + k).innerHTML = barra(C.evaluar(dia.actividades[k]), m); }); vista.querySelectorAll('[data-na]').forEach(b => b.classList.toggle('on', C.evaluar(dia.actividades[b.dataset.na]) === 0)); };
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
    vista.querySelectorAll('input:not(#f)').forEach(i => i.addEventListener('input', teclado));
    vista.querySelectorAll('[data-na]').forEach(b => b.onclick = () => {
      const k = b.dataset.na, on = C.evaluar(dia.actividades[k]) === 0;
      poner(k, on ? '' : 0); $('#a_' + k).value = on ? '' : 0; $('#a_' + k).classList.remove('mal'); cambiar(dia); refrescar();
    });
    $('#resto').onclick = () => {
      for (const [k] of C.ACTIVIDADES) if (dia.actividades[k] === undefined) { dia.actividades[k] = 0; $('#a_' + k).value = 0; }
      cambiar(dia); refrescar();
    };
    $('#f').onchange = e => { if (e.target.value) { fecha = e.target.value; pintar(); } };
    $('#ant').onclick = () => { moverFecha(-1); pintar(); };
    $('#sig').onclick = () => { moverFecha(1); pintar(); };
  }

  const selectorMes = () => { const [a, m] = partes(fecha); return `<div class="fila fecha"><button id="ant" aria-label="Mes anterior">‹</button><b>${nombreMes(m)} ${a}</b><button id="sig" aria-label="Mes siguiente">›</button></div>`; };
  function botonesPeriodo(paso) {
    for (const [id, s] of [['#ant', -1], ['#sig', 1]]) $(id).onclick = () => {
      const [a, m] = partes(fecha); const x = new Date(Date.UTC(a, m + s * paso, 1)); fecha = x.toISOString().slice(0, 10); pintar();
    };
  }

  function vistaMes() {
    const [a, m] = partes(fecha), n = C.diasDelMes(a, m);
    const dias = Array.from({ length: n }, (_, i) => datos[C.iso(a, m, i + 1)]);
    const res = dias.map(d => d ? C.calcular(d) : null);
    const fila = (t, f, cls) => `<tr><td>${t}</td>${dias.map((d, i) => `<td class="${d && cls ? cls(res[i]) : ''}">${d ? esc(f(d, res[i])) : ''}</td>`).join('')}</tr>`;
    vista.innerHTML = selectorMes() + `<div class="card scroll"><table><thead><tr><th></th>${dias.map((_, i) => `<th><a href="#" data-d="${i + 1}" style="color:inherit">${i + 1}</a></th>`).join('')}</tr></thead><tbody>
      ${fila('Wake up', d => d.despertar || '')}${fila('Go to bed', d => d.acostarse || '')}
      ${fila('Despierto', (d, r) => r.despierto ?? '')}
      ${fila('Trabajado', (d, r) => Math.round(r.total * 100) / 100, r => color(r.total, 599, 500))}
      ${fila('Productividad', (d, r) => pct(r.productividad), r => color(r.productividad, .6, .5))}
      ${fila('Cumplimiento', (d, r) => pct(r.cumplimiento), r => color(r.cumplimiento, .7, .6))}
      ${C.ACTIVIDADES.map(([k, t]) => fila(t, d => { const v = C.evaluar(d.actividades[k]); return v === null ? '' : Math.round(v * 100) / 100; })).join('')}
    </tbody></table></div><p class="nota">Toca el número de un día para editarlo.</p>`;
    botonesPeriodo(1);
    vista.querySelectorAll('[data-d]').forEach(e => e.onclick = ev => { ev.preventDefault(); fecha = C.iso(a, m, +e.dataset.d); ir('dia'); });
  }

  function vistaMetas() {
    const [a, m] = partes(fecha), sem = C.semanas(a, m, m < 3 ? 4 : 5);
    const nombres = Object.fromEntries(C.ACTIVIDADES);
    const filas = C.METAS.map(([k, meta, finde]) => {
      const difs = sem.map(([i, f]) => {
        let s = 0; for (let d = i; d <= f; d++) s += C.evaluar(datos[C.iso(a, m, d)]?.actividades[k]) || 0;
        return Math.round((s - meta * C.diasMeta(a, m, i, f, finde)) * 100) / 100;
      });
      const tm = Math.round(difs.reduce((x, y) => x + y, 0) * 100) / 100;
      return `<tr><td>${nombres[k]}</td><td>${meta}</td>${[...difs, tm].map(v => `<td class="${v >= 0 ? 'g' : 'r'}">${v}</td>`).join('')}</tr>`;
    });
    vista.innerHTML = selectorMes() + `<div class="card scroll"><table><thead><tr><th>Actividad</th><th>Meta/día</th>${sem.map(([i, f], w) => `<th>W${w + 1}<br><small>${i}–${f}</small></th>`).join('')}<th>Mes</th></tr></thead><tbody>${filas.join('')}</tbody></table></div>
      <p class="nota">Minutos que sobran (verde) o faltan (rojo). Meditation y Reading cuentan todos los días; el resto, de lunes a viernes. Las semanas aún no terminadas salen en negativo.</p>`;
    botonesPeriodo(1);
  }

  function vistaAnio() {
    const [a] = partes(fecha);
    const suma = Array.from({ length: 12 }, () => ({}));
    let dias = 0, prod = 0, cump = 0, np = 0;
    for (const d of Object.values(datos)) {
      const [, m] = partes(d.fecha), r = C.calcular(d);
      suma[m].total = (suma[m].total || 0) + r.total;
      for (const [k] of C.ACTIVIDADES) suma[m][k] = (suma[m][k] || 0) + (C.evaluar(d.actividades[k]) || 0);
      if (r.total > 0) { dias++; cump += r.cumplimiento || 0; if (r.productividad !== null) { prod += r.productividad; np++; } }
    }
    const grafico = (k, t) => {
      const v = suma.map(s => s[k] || 0), max = Math.max(...v, 1), tot = v.reduce((x, y) => x + y, 0);
      return `<div class="card"><h2>${t} <span class="nota">${Math.round(tot / 60)} h</span></h2><div class="barras">${v.map((x, i) => `<div title="${nombreMes(i)}: ${Math.round(x)} min"><i style="height:${x / max * 70}px"></i>${nombreMes(i).slice(0, 1).toUpperCase()}</div>`).join('')}</div></div>`;
    };
    vista.innerHTML = `<div class="fila fecha"><button id="ant" aria-label="Año anterior">‹</button><b>${a}</b><button id="sig" aria-label="Año siguiente">›</button></div>
      <div class="kpis"><div class="kpi"><b>${dias}</b><small>Días registrados</small></div><div class="kpi"><b>${pct(np ? prod / np : null)}</b><small>Productividad media</small></div>
      <div class="kpi"><b>${pct(dias ? cump / dias : null)}</b><small>Cumplimiento medio</small></div><div class="kpi"><b>${Math.round(suma.reduce((x, s) => x + (s.total || 0), 0) / 60)}</b><small>Horas totales</small></div></div>
      <div class="graficos">${grafico('total', 'Total time worked')}${C.ACTIVIDADES.map(([k, t]) => grafico(k, t)).join('')}</div>`;
    botonesPeriodo(12);
  }

  // ---------- Datos: importar y descargar ----------
  async function buscarPlantilla() {
    const { data, error } = await sb.storage.from('plantillas').list(uid);
    if (error) throw error;
    const f = data.find(x => /^plantilla-\d{4}\.xlsx$/.test(x.name));
    return f ? { nombre: f.name, anio: +f.name.match(/\d{4}/)[0] } : null;
  }
  function vistaDatos() {
    const [a] = partes(fecha);
    vista.innerHTML = `<div class="card"><h2>Descargar para Google Sheets</h2><p class="nota">Tu archivo original rellenado con los datos del año elegido.</p>
        <div class="fila"><label for="ae">Año</label><input id="ae" type="number" value="${a}" style="width:100px"><button class="pri" id="exp">Descargar .xlsx</button></div></div>
      <div class="card"><h2>Importar tu Excel (una sola vez)</h2><p class="nota">Carga el historial y guarda el archivo como plantilla privada para las descargas.</p>
        <div class="fila"><label for="ai">Año de los datos</label><input id="ai" type="number" value="2026" style="width:100px"><input id="arch" type="file" accept=".xlsx"></div></div>
      <div class="card"><button id="salir">Cerrar sesión</button></div><p class="nota" id="msg" role="status"></p>`;
    const msg = t => { const e = $('#msg'); if (e) e.textContent = t; };
    $('#arch').onchange = async e => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const anio = +$('#ai').value; msg('Leyendo…');
        const bytes = await file.arrayBuffer(), dias = await window.Excel.importar(JSZip, bytes, anio);
        if (!confirm(`Se encontraron ${dias.length} días de ${anio}. Los días que ya existan en la página se reemplazarán. ¿Importar?`)) return msg('Importación cancelada.');
        msg('Subiendo…');
        const vieja = await buscarPlantilla();
        const nombre = `plantilla-${anio}.xlsx`;
        const up = await sb.storage.from('plantillas').upload(`${uid}/${nombre}`, file, { upsert: true });
        if (up.error) throw up.error;
        if (vieja && vieja.nombre !== nombre) await sb.storage.from('plantillas').remove([`${uid}/${vieja.nombre}`]);
        for (let i = 0; i < dias.length; i += 100) {
          const { error } = await sb.from('dias').upsert(dias.slice(i, i + 100).map(d => ({ user_id: uid, ...d })), { onConflict: 'user_id,fecha' });
          if (error) throw error;
        }
        anioCargado = null; msg(`Listo: ${dias.length} días importados.`);
      } catch (err) { msg('Error: ' + err.message); } finally { e.target.value = ''; }
    };
    $('#exp').onclick = async () => {
      try {
        const anio = +$('#ae').value; msg('Preparando…');
        if (!await enviar()) throw new Error('Hay cambios sin guardar. Revisa tu conexión.');
        const p = await buscarPlantilla();
        if (!p) throw new Error('Primero importa tu Excel original (abajo).');
        const d = await sb.storage.from('plantillas').download(`${uid}/${p.nombre}`);
        if (d.error) throw d.error;
        await cargarAnio(anio, true);
        const blob = await window.Excel.exportar(JSZip, await d.data.arrayBuffer(), p.anio, anio, Object.values(datos));
        const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `Daily Follow Up ${anio}.xlsx`; link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        msg('Descargado. En Google Drive: Nuevo → Subir archivo → abrir con Hojas de cálculo de Google.');
      } catch (err) { msg('Error: ' + err.message); }
    };
    $('#salir').onclick = async () => {
      if (!await enviar()) return msg('Hay cambios sin guardar; conéctate antes de salir.');
      await sb.auth.signOut(); location.reload();
    };
  }

  const VISTAS = { dia: vistaDia, mes: vistaMes, metas: vistaMetas, anio: vistaAnio, datos: vistaDatos };
  async function pintar(forzar) {
    try {
      await cargarAnio(partes(fecha)[0], forzar);
      document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === actual));
      VISTAS[actual]();
    } catch (e) {
      vista.innerHTML = `<div class="card"><p>No se pudo cargar: ${esc(e.message)}</p><p class="nota">Si no usaste la página en varios días, revisa que tu proyecto de Supabase no esté pausado.</p><button onclick="location.reload()">Reintentar</button></div>`;
    }
  }
  function ir(v) { actual = v; pintar(); }

  function login() {
    vista.innerHTML = `<form class="login card"><h2>Tu día, medido como una cuenta de trading</h2><p class="nota">Entra para registrar y ver tu progreso.</p><input type="email" id="em" placeholder="Correo" autocomplete="username" required><input type="password" id="pw" placeholder="Contraseña" autocomplete="current-password" required><button class="pri">Entrar</button><p class="nota" id="err"></p></form>`;
    vista.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const { data, error } = await sb.auth.signInWithPassword({ email: $('#em').value, password: $('#pw').value });
      if (error) $('#err').textContent = 'No se pudo entrar: ' + error.message; else entrar(data.user);
    };
  }
  async function entrar(user) {
    uid = user.id; $('#nav').hidden = false;
    await pintar(); enviar();
  }

  async function iniciar() {
    const c = window.CONFIG || {};
    if (!c.SUPABASE_URL || !c.SUPABASE_ANON_KEY) { vista.innerHTML = '<div class="card"><h2>Falta conectar Supabase</h2><p>Completa el archivo <b>config.js</b> siguiendo el README.</p></div>'; return; }
    if (!window.supabase) { vista.innerHTML = '<div class="card">No se pudo cargar. Revisa tu conexión y recarga.</div>'; return; }
    sb = window.supabase.createClient(c.SUPABASE_URL, c.SUPABASE_ANON_KEY);
    document.querySelectorAll('nav button').forEach(b => b.onclick = () => ir(b.dataset.v));
    const { data } = await sb.auth.getSession();
    if (data.session) entrar(data.session.user); else login();
    window.addEventListener('online', () => uid && enviar());
    // Al volver a la pestaña, traer lo que se haya guardado desde otro dispositivo.
    document.addEventListener('visibilitychange', async () => {
      if (!uid) return;
      const ok = await enviar();
      if (document.visibilityState === 'visible' && ok && actual !== 'datos') pintar(true);
    });
  }
  iniciar();
})();
