/* 2027 tab: personal objectives, each with optional small steps. Reaching 100% moves it to Achieved. */
(function () {
  const $ = s => document.querySelector(s);
  const YEAR = 2027;
  let list = [], adding = false, showDone = false, queue = Promise.resolve();

  const progress = o => o.done ? 100 : o.steps.length ? Math.round(o.steps.filter(s => s.done).length / o.steps.length * 100) : 0;

  async function view(ctx) {
    const { sb, vista, esc } = ctx;
    await queue; // finish pending saves before reading again
    const { data, error } = await sb.from('objectives').select('id,title,steps,done,created').eq('year', YEAR).order('created');
    if (error) { vista.innerHTML = `<div class="card"><p>Could not load your objectives: ${esc(error.message)}</p><p class="nota">If this is the first time, run supabase-objectives.sql in Supabase.</p></div>`; return; }
    list = data;
    draw(ctx);
  }

  function draw(ctx, note = '') {
    const { sb, vista, esc } = ctx;
    const active = list.filter(o => progress(o) < 100), done = list.filter(o => progress(o) === 100);
    const overall = list.length ? Math.round(list.reduce((t, o) => t + progress(o), 0) / list.length) : 0;
    const bar = p => `<div class="barra ${p === 100 ? 'ok' : ''}"><i style="width:${p}%"></i></div>`;
    const card = o => `<div class="card objective" data-id="${o.id}">
        <div class="ohead"><b>${esc(o.title)}</b><span class="pill ${progress(o) === 100 ? 'g' : ''}">${progress(o)}%</span></div>${bar(progress(o))}
        ${o.steps.map((s, i) => `<div class="step"><label><input type="checkbox" data-step="${i}" ${s.done ? 'checked' : ''}><span>${esc(s.text)}</span></label>
          <button data-remove="${i}" aria-label="Remove sub-goal ${esc(s.text)}">×</button></div>`).join('')}
        ${progress(o) < 100 ? `<form class="addstep"><input type="text" maxlength="120" placeholder="Add a sub-goal" aria-label="New sub-goal for ${esc(o.title)}"><button>Add</button></form>` : ''}
        <div class="fila actions">${!o.steps.length ? `<button data-done>${o.done ? 'Move back to active' : 'Mark as achieved'}</button>` : ''}<button data-delete>Delete</button></div></div>`;

    vista.innerHTML = `<div class="card"><div class="cabeza"><div><div class="cifra">${overall}%</div><small>My ${YEAR} goals: ${done.length} of ${list.length} achieved</small></div></div>${bar(overall)}</div>
      <div class="fila toolbar"><button id="achieved" aria-expanded="${showDone}" ${done.length ? '' : 'disabled'}>${showDone ? 'Hide achieved' : 'Achieved'} (${done.length})</button>
        <button class="pri" id="newobj" aria-expanded="${adding}">${adding ? 'Close' : 'Add objective'}</button></div>
      ${adding ? `<form class="card" id="objform"><h2>New objective</h2><div class="fields">
        <label class="wide">Objective<input type="text" id="ot" required maxlength="160"></label>
        <label class="wide">Sub-goals, one per line (optional)<textarea id="os" rows="4"></textarea></label></div><button class="pri">Save objective</button></form>` : ''}
      <p class="nota" id="omsg" role="status">${note}</p>
      ${active.map(card).join('') || `<div class="card"><p>${list.length ? 'All your objectives are achieved.' : `Write your first objective for ${YEAR}.`}</p></div>`}
      ${showDone && done.length ? `<h2>Achieved</h2>${done.map(card).join('')}` : ''}`;

    const message = t => { const e = $('#omsg'); if (e) e.textContent = t; };
    const failed = async error => { message('Not saved: ' + error.message); };
    // Saves run one after another, so quick taps never overwrite each other.
    const save = (o, note) => {
      draw(ctx, 'Saving…');
      queue = queue.then(async () => {
        const { error } = await sb.from('objectives').update({ steps: o.steps, done: o.done }).eq('id', o.id);
        if (error) await failed(error); else message(note || 'Saved ✓');
      });
    };

    $('#achieved').onclick = () => { showDone = !showDone; draw(ctx); };
    $('#newobj').onclick = () => { adding = !adding; draw(ctx); if (adding) $('#ot').focus(); };
    if (adding) $('#objform').onsubmit = async e => {
      e.preventDefault();
      const title = $('#ot').value.trim(); if (!title) return;
      const steps = $('#os').value.split('\n').map(t => t.trim()).filter(Boolean).map(text => ({ text, done: false }));
      e.submitter && (e.submitter.disabled = true);
      const { error } = await sb.from('objectives').insert([{ year: YEAR, title, steps }]);
      if (error) { if (e.submitter) e.submitter.disabled = false; return failed(error); }
      adding = false; await view(ctx); message('Objective saved ✓');
    };
    vista.querySelectorAll('.objective').forEach(el => {
      const o = list.find(x => x.id === el.dataset.id);
      const after = () => progress(o) === 100 ? 'Achieved! You can find it under the Achieved button.' : '';
      el.querySelectorAll('[data-step]').forEach(c => c.onchange = () => { o.steps[+c.dataset.step].done = c.checked; save(o, after()); });
      el.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => {
        if (!confirm(`Remove the sub-goal "${o.steps[+b.dataset.remove].text}"?`)) return;
        o.steps.splice(+b.dataset.remove, 1); save(o, after());
      });
      const form = el.querySelector('.addstep');
      if (form) form.onsubmit = e => {
        e.preventDefault();
        const text = form.querySelector('input').value.trim(); if (!text) return;
        o.steps.push({ text, done: false }); o.done = false; save(o);
      };
      const toggle = el.querySelector('[data-done]');
      if (toggle) toggle.onclick = () => { o.done = !o.done; save(o, after()); };
      el.querySelector('[data-delete]').onclick = async () => {
        if (!confirm(`Delete "${o.title}"? This cannot be undone.`)) return;
        await queue;
        const { error } = await sb.from('objectives').delete().eq('id', o.id);
        if (error) return failed(error);
        await view(ctx); message('Objective deleted');
      };
    });
  }

  const busy = () => adding || [...document.querySelectorAll('.addstep input')].some(i => i.value);
  window.Objectives = { view, busy };
})();
