/* Classes tab: the same information as your CL sheet (student, date, status, classroom rent and price). */
(function () {
  const $ = s => document.querySelector(s);
  const open = new Set();
  let all = [], scope = 'month', form = null, importing = false; // form: null (hidden), {} (new) or the class being edited

  const money = v => (Math.round(v * 100) / 100).toLocaleString('en-US');
  const sum = (list, key) => list.reduce((t, c) => t + Number(c[key]), 0);
  const today = () => { const d = new Date(); return window.Core.iso(d.getFullYear(), d.getMonth(), d.getDate()); };

  async function fetchAll(sb) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('classes').select('id,date,student,status,rent,price,pos').order('date').order('id').range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) return rows;
    }
  }

  async function view(ctx) {
    const { sb, vista, esc } = ctx;
    try { all = await fetchAll(sb); }
    catch (e) { vista.innerHTML = `<div class="card"><p>Could not load classes: ${esc(e.message)}</p><p class="nota">If this is the first time, run supabase-classes.sql in Supabase.</p></div>`; return; }
    draw(ctx);
  }

  function draw(ctx) {
    const { sb, vista, esc, year, month, monthName, move } = ctx;
    const prefix = `${year}-${String(month + 1).padStart(2, '0')}`;
    const inMonth = all.filter(c => c.date.startsWith(prefix));
    const shown = scope === 'month' ? inMonth : all.filter(c => c.status === 'Pending');
    const pending = inMonth.filter(c => c.status === 'Pending');
    const students = [...new Set(shown.map(c => c.student))].map(name => {
      const list = shown.filter(c => c.student === name), owed = list.filter(c => c.status === 'Pending');
      return { name, list, owed, due: sum(owed, 'price'), total: sum(list, 'price') };
    }).sort((a, b) => b.due - a.due || a.name.localeCompare(b.name));
    const kpi = (v, t) => `<div class="kpi"><b>${money(v)}</b><small>${t}</small></div>`;

    vista.innerHTML = `<div class="fila fecha"><button id="ant" aria-label="Previous month">‹</button><b>${monthName} ${year}</b><button id="sig" aria-label="Next month">›</button></div>
      <div class="kpis five">${kpi(sum(inMonth, 'price'), 'Earned this month')}${kpi(sum(inMonth, 'price') - sum(pending, 'price'), 'Received')}${kpi(sum(pending, 'price'), 'Owed to you')}${kpi(sum(inMonth, 'rent'), 'Classroom rent')}${kpi(sum(inMonth, 'price') - sum(inMonth, 'rent'), 'Earned minus rent')}</div>
      <div class="fila toolbar"><div class="fila"><button data-scope="month" class="${scope === 'month' ? 'sel' : ''}">This month</button><button data-scope="pending" class="${scope === 'pending' ? 'sel' : ''}">All pending</button></div>
        <button class="pri" id="new">${form && !form.id ? 'Close' : 'Add class'}</button></div>
      ${form ? formHtml(esc) : ''}
      ${!all.some(c => c.pos != null) ? `<div class="fila herramientas"><button id="imptoggle" aria-expanded="${importing}">${importing ? 'Close import' : 'Import'}</button></div>
        ${importing ? '<div class="card"><p>Bring the classes from your CL sheet. You only need to do this once.</p><button id="imp">Import classes from my Excel</button></div>' : ''}` : ''}
      ${!all.length ? '<div class="card"><p>No classes yet.</p></div>' : ''}
      ${all.length && !students.length ? `<div class="card"><p>${scope === 'month' ? 'No classes this month.' : 'Nobody owes you anything.'}</p></div>` : ''}
      ${students.map((s, i) => `<details class="card student" data-name="${esc(s.name)}" ${open.has(s.name) ? 'open' : ''}>
        <summary><span><b>${esc(s.name)}</b><small>${s.list.length} ${s.list.length === 1 ? 'class' : 'classes'}, total ${money(s.total)}</small></span>
          <span class="pill ${s.due ? 'y' : 'g'}">${s.due ? 'Owes ' + money(s.due) : 'Paid'}</span></summary>
        ${s.list.map(c => `<div class="lesson"><span><b>${new Date(c.date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</b>
            <small>${money(c.price)}${Number(c.rent) ? ', rent ' + money(c.rent) : ', no rent'}</small></span>
          <button class="status ${c.status === 'Paid' ? 'g' : 'y'}" data-toggle="${c.id}" title="Change status">${c.status}</button>
          <button data-edit="${c.id}">Edit</button></div>`).join('')}
        ${s.owed.length ? `<button class="pri" data-payall="${i}">Mark ${money(s.due)} as paid</button>` : ''}
      </details>`).join('')}
      <p class="nota" id="cmsg" role="status"></p>`;

    const message = t => { $('#cmsg').textContent = t; };
    const reload = async () => { all = await fetchAll(sb); draw(ctx); };
    const run = async (query, done) => {
      message('Saving…');
      const { error } = await query;
      if (error) return message('Not saved: ' + error.message);
      if (done) done();
      await reload(); message('Saved ✓');
    };

    $('#ant').onclick = () => move(-1);
    $('#sig').onclick = () => move(1);
    vista.querySelectorAll('[data-scope]').forEach(b => b.onclick = () => { scope = b.dataset.scope; draw(ctx); });
    $('#new').onclick = () => { form = form && !form.id ? null : {}; draw(ctx); };
    vista.querySelectorAll('details').forEach(d => d.ontoggle = () => { open[d.open ? 'add' : 'delete'](d.dataset.name); });
    vista.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => {
      const c = all.find(x => x.id === b.dataset.toggle);
      run(sb.from('classes').update({ status: c.status === 'Paid' ? 'Pending' : 'Paid' }).eq('id', c.id));
    });
    vista.querySelectorAll('[data-payall]').forEach(b => b.onclick = () => {
      const s = students[+b.dataset.payall];
      if (!confirm(`Mark ${s.owed.length} classes from ${s.name} (${money(s.due)}) as paid?`)) return;
      run(sb.from('classes').update({ status: 'Paid' }).in('id', s.owed.map(c => c.id)));
    });
    vista.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { form = all.find(x => x.id === b.dataset.edit); draw(ctx); $('#class').scrollIntoView(); });
    if ($('#imptoggle')) $('#imptoggle').onclick = () => { importing = !importing; draw(ctx); };
    if ($('#imp')) $('#imp').onclick = async () => {
      try {
        message('Reading your Excel…');
        const rows = await ctx.importClasses();
        if (!confirm(`Found ${rows.length} classes. Import them?`)) return message('Import cancelled.');
        for (let i = 0; i < rows.length; i += 200) {
          const { error } = await sb.from('classes').insert(rows.slice(i, i + 200));
          if (error) throw error;
        }
        importing = false; await reload(); message(`Done: ${rows.length} classes imported.`);
      } catch (e) { message('Error: ' + e.message); }
    };
    if (!form) return;

    // Choosing a known student fills in the price and rent of their latest class.
    $('#cs').onchange = () => {
      if (form.id) return;
      const last = [...all].reverse().find(c => c.student === $('#cs').value.trim());
      if (!last) return;
      $('#cp').value = last.price; $('#cr').checked = Number(last.rent) > 0; $('#ca').value = Number(last.rent) || ''; $('#ca').disabled = !$('#cr').checked;
    };
    $('#cr').onchange = () => { $('#ca').disabled = !$('#cr').checked; if ($('#cr').checked) $('#ca').focus(); };
    $('#class').onsubmit = e => {
      e.preventDefault();
      const row = { student: $('#cs').value.trim(), date: $('#cd').value, status: $('#ct').value, price: +$('#cp').value, rent: $('#cr').checked ? +$('#ca').value || 0 : 0 };
      if (!row.student) return;
      const id = form.id;
      run(id ? sb.from('classes').update(row).eq('id', id) : sb.from('classes').insert([row]), () => { form = null; open.add(row.student); });
    };
    if ($('#del')) $('#del').onclick = () => {
      if (confirm('Delete this class?')) run(sb.from('classes').delete().eq('id', form.id), () => { form = null; });
    };
    if ($('#cancel')) $('#cancel').onclick = () => { form = null; draw(ctx); };
  }

  function formHtml(esc) {
    const c = form, names = [...new Set(all.map(x => x.student))].sort();
    return `<form class="card" id="class"><h2>${c.id ? 'Edit class' : 'New class'}</h2><div class="fields">
      <label class="wide">Student<input id="cs" list="names" required maxlength="80" autocomplete="off" value="${esc(c.student)}"></label>
      <datalist id="names">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <label>Class date<input id="cd" type="date" required value="${c.date || today()}"></label>
      <label>Price<input id="cp" type="number" min="0" step="any" required value="${esc(c.price)}"></label>
      <label class="check"><input id="cr" type="checkbox" ${Number(c.rent) ? 'checked' : ''}> I rented a classroom</label>
      <label>Rent cost<input id="ca" type="number" min="0" step="any" value="${Number(c.rent) || ''}" ${Number(c.rent) ? '' : 'disabled'}></label>
      <label class="wide">Payment status<select id="ct"><option ${c.status !== 'Paid' ? 'selected' : ''}>Pending</option><option ${c.status === 'Paid' ? 'selected' : ''}>Paid</option></select></label></div>
      <div class="fila"><button class="pri">Save class</button>${c.id ? '<button type="button" id="cancel">Cancel</button><button type="button" id="del">Delete</button>' : ''}</div></form>`;
  }

  window.Classes = { view, fetchAll, busy: () => !!form };
})();
