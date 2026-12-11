import { state, r2, addMenuDate, updateRecipeIngredients, todayStr } from '../state.js';

let subTab = 'CALENDAR';
let monthFilter = '2026-12';
let suggestMonth = '2027-01';
let scalePortions = 40;
let showAddMenu = false;
let editingRecipeId = null;

function getOpenServiceDates(ym) {
  const [y, m] = ym.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const taken = new Set(state.menu.map(x => x.service_date));
  const dates = [];
  for (let d = 1; d <= lastDay; d++) {
    const dt = new Date(y, m - 1, d, 12, 0, 0);
    if ([1, 2, 3, 5].includes(dt.getDay())) {
      const ds = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (!taken.has(ds)) dates.push(ds);
    }
  }
  return dates;
}

function computeFifoSuggestions(targetYm) {
  const today = todayStr();
  const committed = {};
  const plannedMeals = state.menu.filter(m => m.status === 'PLANNED' && m.recipe_id);

  for (const day of plannedMeals) {
    const rec = state.recipes.find(r => r.id === day.recipe_id);
    if (!rec) continue;
    const scale = Number(day.planned_portions || 40) / Math.max(1, Number(rec.base_servings || 40));
    for (const ing of rec.ingredients || []) {
      committed[ing.item_id] = r2((committed[ing.item_id] || 0) + Number(ing.qty || 0) * scale);
    }
  }

  const activeTags = state.tags.filter(t => t.status === 'ACTIVE');
  const fifoItems = [];
  const freeMap = {};

  for (const item of state.inventory) {
    const comm = committed[item.id] || 0;
    const free = Math.max(0, r2(Number(item.on_hand || 0) - comm));
    freeMap[item.id] = free;
    if (free <= 0.01) continue;

    const isPerishable = Boolean(item.salad_bar_bay) || /cooler|dairy/i.test(`${item.zone} ${item.vendor}`);
    const tagMatch = activeTags.find(t => String(t.item_name || '').toLowerCase().includes(String(item.name || '').toLowerCase()));
    const isSurplus = free >= Math.max(2, Number(item.par || 0) * 1.5);

    let urgency = 0;
    let badge = '';
    if (tagMatch) { urgency = 35; badge = `Tag: use by ${tagMatch.use_by_date}`; }
    else if (isPerishable) { urgency = 25; badge = `Perishable (${item.zone})`; }
    else if (isSurplus) { urgency = 15; badge = `Surplus (${free} ${item.unit})`; }
    if (urgency > 0) fifoItems.push({ item, free, comm, urgency, badge });
  }
  fifoItems.sort((a, b) => b.urgency - a.urgency);

  const fifoById = {};
  fifoItems.forEach(f => { fifoById[f.item.id] = f; });

  const servedRows = state.menu.filter(m => m.status === 'SERVED' && Number(m.served_portions || 0) > 0);
  const avgOverall = servedRows.length
    ? Math.round(servedRows.reduce((s, m) => s + Number(m.served_portions), 0) / servedRows.length)
    : 40;
  const targetPortions = Math.max(30, avgOverall);

  const scored = state.recipes.map(rec => {
    const ings = rec.ingredients || [];
    const scale = targetPortions / Math.max(1, Number(rec.base_servings || 40));
    let covered = 0;
    let fifoPts = 0;
    const usesFifo = [];
    const needsOrder = [];

    for (const ing of ings) {
      const inv = state.inventory.find(i => i.id === ing.item_id);
      if (!inv) continue;
      const need = r2(Number(ing.qty || 0) * scale);
      const avail = freeMap[inv.id] || 0;
      if (avail >= need) {
        covered++;
        if (fifoById[inv.id]) {
          fifoPts += fifoById[inv.id].urgency;
          usesFifo.push(inv.name);
        }
      } else {
        needsOrder.push({ name: inv.name, short: Math.ceil(r2(need - avail)), unit: inv.unit });
      }
    }

    const covPct = ings.length ? Math.round((covered / ings.length) * 100) : 50;
    const hist = servedRows.filter(m => m.recipe_id === rec.id);
    const avgServed = hist.length ? Math.round(hist.reduce((s, m) => s + Number(m.served_portions), 0) / hist.length) : 0;
    const inTarget = state.menu.filter(m => m.recipe_id === rec.id && m.service_date.startsWith(targetYm)).length;

    const stockScore = Math.round((covPct / 100) * 40);
    const fifoScore = Math.min(30, Math.round(fifoPts * 0.6));
    const popScore = avgServed >= targetPortions ? 20 : avgServed > 0 ? 15 : 12;
    const popLabel = avgServed >= targetPortions ? `Crowd Favorite (${avgServed})` : avgServed > 0 ? `Avg ${avgServed} served` : 'Fresh Rotation';
    const varietyScore = inTarget === 0 ? 10 : Math.max(0, 6 - inTarget * 3);
    const totalScore = Math.min(100, stockScore + fifoScore + popScore + varietyScore);

    return { rec, totalScore, covPct, usesFifo, needsOrder, popLabel, inTarget };
  }).sort((a, b) => b.totalScore - a.totalScore);

  return {
    plannedCount: plannedMeals.length,
    targetPortions,
    activeTags: activeTags.filter(t => t.use_by_date >= today || t.status === 'ACTIVE').slice(0, 6),
    fifoItems,
    openDates: getOpenServiceDates(targetYm),
    scored
  };
}

export function renderMenu(el) {
  const topToggle = `
    <div class="flex flex-wrap items-center justify-between gap-2 mb-4 bg-white border rounded-xl p-3">
      <div class="flex flex-wrap gap-1.5">
        <button data-menu-sub="CALENDAR" class="px-3 py-1.5 rounded text-xs font-bold ${subTab === 'CALENDAR' ? 'bg-red-700 text-white' : 'bg-slate-100 hover:bg-slate-200'}">📅 Menu Calendar &amp; Recipes</button>
        <button data-menu-sub="FIFO" class="px-3 py-1.5 rounded text-xs font-bold ${subTab === 'FIFO' ? 'bg-red-700 text-white' : 'bg-slate-100 hover:bg-slate-200'}">🧠 FIFO Menu Suggestions</button>
      </div>
      ${subTab === 'FIFO' ? `
        <div class="flex items-center gap-2 text-xs">
          <span class="font-semibold text-slate-600">Plan For:</span>
          <select id="fifo-month-sel" class="border rounded px-2.5 py-1 text-xs font-bold">
            <option value="2026-12" ${suggestMonth === '2026-12' ? 'selected' : ''}>December 2026</option>
            <option value="2027-01" ${suggestMonth === '2027-01' ? 'selected' : ''}>January 2027</option>
            <option value="2027-02" ${suggestMonth === '2027-02' ? 'selected' : ''}>February 2027</option>
          </select>
        </div>
      ` : ''}
    </div>
  `;

  if (subTab === 'FIFO') {
    const data = computeFifoSuggestions(suggestMonth);
    const readyCount = data.scored.filter(s => s.needsOrder.length === 0).length;

    el.innerHTML = topToggle + `
      <div class="space-y-4">
        <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div class="bg-white border rounded-xl p-3">
            <div class="text-xs text-slate-500">Current Menu Reserved</div>
            <div class="text-xl font-bold">${data.plannedCount} Planned Meals</div>
          </div>
          <div class="bg-white border rounded-xl p-3">
            <div class="text-xs text-slate-500">100% In Stock Recipes</div>
            <div class="text-xl font-bold text-emerald-700">${readyCount} of ${data.scored.length}</div>
          </div>
          <div class="bg-white border rounded-xl p-3">
            <div class="text-xs text-slate-500">FIFO / Surplus Items</div>
            <div class="text-xl font-bold text-amber-600">${data.fifoItems.length}</div>
          </div>
          <div class="bg-white border rounded-xl p-3">
            <div class="text-xs text-slate-500">Open Dates (${suggestMonth})</div>
            <div class="text-xl font-bold text-red-700">${data.openDates.length}</div>
          </div>
        </div>

        <section class="bg-white border border-amber-200 rounded-xl p-4 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-bold text-sm text-amber-900">Living Stock to Use First (After Current Menu Commitments)</h3>
            <span class="text-xs text-slate-500">Calculated at ~${data.targetPortions} portions/day</span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${data.fifoItems.slice(0, 12).map(f => `
              <span class="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-xs">
                <strong>${f.item.name}</strong>: ${f.free} ${f.item.unit} free${f.comm > 0 ? ` (${f.comm} reserved)` : ''} · <span class="text-red-700 font-semibold">${f.badge}</span>
              </span>
            `).join('') || '<span class="text-xs text-slate-500">No excess perishable or surplus stock projected after current planned meals.</span>'}
          </div>
        </section>

        <section class="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
          ${data.scored.map(s => {
            const zeroOrder = s.needsOrder.length === 0;
            return `
              <div class="bg-white border rounded-xl p-3.5 flex flex-col justify-between gap-3 text-xs">
                <div class="space-y-1.5">
                  <div class="flex items-start justify-between gap-2">
                    <div class="font-bold text-sm text-slate-900">${s.rec.name}</div>
                    <span class="px-2 py-0.5 rounded-full font-bold text-[10px] shrink-0 ${s.totalScore >= 80 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}">${s.totalScore}% match</span>
                  </div>
                  <div class="flex flex-wrap gap-1">
                    <span class="px-2 py-0.5 rounded font-bold text-[10px] ${zeroOrder ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${zeroOrder ? '100% Free In Stock' : `${s.covPct}% In Stock`}</span>
                    <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">${s.popLabel}</span>
                    ${s.inTarget > 0 ? `<span class="px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-bold">Planned ×${s.inTarget}</span>` : ''}
                  </div>
                  ${s.usesFifo.length ? `<div class="text-emerald-800"><strong>Uses FIFO/Surplus:</strong> ${s.usesFifo.slice(0, 3).join(', ')}</div>` : ''}
                  ${zeroOrder
                    ? '<div class="text-slate-500">No vendor order needed after current menu commitments.</div>'
                    : `<div class="text-amber-900"><strong>Needs Order:</strong> ${s.needsOrder.slice(0, 2).map(n => `${n.name} (${n.short} ${n.unit})`).join(', ')}${s.needsOrder.length > 2 ? ` +${s.needsOrder.length - 2} more` : ''}</div>`
                  }
                </div>

                <div class="pt-2 border-t flex items-center gap-1.5">
                  ${data.openDates.length ? `
                    <select data-plan-date="${s.rec.id}" class="border rounded px-2 py-1 text-xs flex-1 bg-white">
                      ${data.openDates.map(ds => `<option value="${ds}">${ds}</option>`).join('')}
                    </select>
                    <button data-plan-rec="${s.rec.id}" class="px-3 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs">+ Plan</button>
                  ` : `<span class="text-slate-500">All open dates in ${suggestMonth} are filled.</span>`}
                </div>
              </div>
            `;
          }).join('')}
        </section>
      </div>
    `;

    el.querySelectorAll('[data-menu-sub]').forEach(b => b.onclick = () => { subTab = b.dataset.menuSub; renderMenu(el); });
    el.querySelector('#fifo-month-sel').onchange = (e) => { suggestMonth = e.target.value; renderMenu(el); };
    el.querySelectorAll('[data-plan-rec]').forEach(b => b.onclick = async () => {
      const recId = b.dataset.planRec;
      const rec = state.recipes.find(r => r.id === recId);
      const dt = el.querySelector(`[data-plan-date="${recId}"]`)?.value;
      if (!rec || !dt) return;
      try {
        await addMenuDate({
          service_date: dt,
          recipe_id: rec.id,
          title: rec.name,
          status: 'PLANNED',
          planned_portions: data.targetPortions
        });
        window.showToast(`Planned ${rec.name} on ${dt} — Adaptive POs updated!`);
        renderMenu(el);
      } catch (err) { window.showToast(err.message, true); }
    });
    return;
  }

  const days = state.menu.filter(m => !monthFilter || m.service_date.startsWith(monthFilter));

  el.innerHTML = topToggle + `
    <div class="grid lg:grid-cols-3 gap-5">
      <section class="lg:col-span-2 bg-white border rounded-xl p-4">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 class="font-bold text-base">Service Menu Calendar</h2>
          <div class="flex flex-wrap gap-1.5">
            ${[['2026-11', 'Nov 2026'], ['2026-12', 'Dec 2026'], ['2027-01', 'Jan 2027'], ['2027-02', 'Feb 2027'], ['', 'All']].map(([val, lbl]) => `
              <button data-month="${val}" class="px-2.5 py-1 rounded text-xs font-semibold ${monthFilter === val ? 'bg-slate-900 text-white' : 'bg-slate-100'}">${lbl}</button>
            `).join('')}
            <button id="btn-toggle-add-menu" class="px-2.5 py-1 rounded text-xs font-bold bg-red-700 text-white hover:bg-red-800">${showAddMenu ? 'Close' : '+ Add Date'}</button>
          </div>
        </div>

        ${showAddMenu ? `
          <form id="add-menu-form" class="border border-slate-200 rounded-xl p-3.5 mb-4 bg-slate-50 grid sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label class="block text-[11px] font-semibold text-slate-600 mb-1">Service Date</label>
              <input id="nm-date" type="date" required value="2027-01-04" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" />
            </div>
            <div class="sm:col-span-2">
              <label class="block text-[11px] font-semibold text-slate-600 mb-1">Recipe</label>
              <select id="nm-recipe" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white">
                <option value="">— Custom Meal / Leftovers / Closed —</option>
                ${state.recipes.map(r => `<option value="${r.id}">${r.name}</option>`).join('')}
              </select>
            </div>
            <div>
              <label class="block text-[11px] font-semibold text-slate-600 mb-1">Planned Portions</label>
              <input id="nm-portions" type="number" min="0" value="40" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" />
            </div>
            <div class="sm:col-span-2">
              <label class="block text-[11px] font-semibold text-slate-600 mb-1">Custom Title (Optional)</label>
              <input id="nm-title" placeholder="Leave blank to use recipe name" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" />
            </div>
            <div>
              <label class="block text-[11px] font-semibold text-slate-600 mb-1">Status</label>
              <select id="nm-status" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white">
                <option value="PLANNED">PLANNED</option>
                <option value="CLOSED">CLOSED</option>
              </select>
            </div>
            <div class="flex items-end">
              <button type="submit" class="w-full py-2 bg-slate-900 text-white font-bold rounded-lg hover:bg-slate-800 shadow-sm">Save Date</button>
            </div>
          </form>
        ` : ''}

        <div class="divide-y">
          ${days.map(d => {
            const badge = d.status === 'SERVED' ? 'bg-emerald-100 text-emerald-800'
              : d.status === 'CLOSED' ? 'bg-slate-200 text-slate-600'
              : 'bg-blue-100 text-blue-800';
            return `
              <div class="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="flex items-center gap-2">
                    <span class="font-mono text-xs font-bold text-slate-600">${d.service_date}</span>
                    <span class="px-2 py-0.5 rounded text-[10px] font-bold ${badge}">${d.status}</span>
                  </div>
                  <div class="font-semibold text-sm mt-0.5">${d.title}</div>
                  <div class="text-xs text-slate-500">
                    ${d.status === 'SERVED'
                      ? `Cooked: ${d.cooked_portions ?? '-'} · Served: ${d.served_portions ?? '-'} · Leftovers: ${d.leftovers_saved ?? 0}`
                      : d.status === 'PLANNED' ? `Planned: ${d.planned_portions} portions` : 'Closed'}
                    ${d.eod_notes ? ` · ${d.eod_notes}` : ''}
                  </div>
                </div>
                ${d.status !== 'CLOSED' ? `
                  <button data-eod-date="${d.service_date}" class="px-3 py-1.5 rounded text-xs font-semibold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100">
                    ${d.status === 'SERVED' ? 'Edit EOD' : 'Enter EOD'}
                  </button>
                ` : ''}
              </div>
            `;
          }).join('') || '<p class="text-xs text-slate-500 py-4">No dates scheduled in this month yet. Click <strong>+ Add Date</strong> or switch to <strong>🧠 FIFO Menu Suggestions</strong>.</p>'}
        </div>
      </section>

      <section class="bg-white border rounded-xl p-4 space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="font-bold text-base">Recipe Scaler &amp; Links</h2>
          <label class="text-xs font-semibold flex items-center gap-1.5">
            Portions:
            <input id="rec-scale" type="number" min="10" max="200" step="5" value="${scalePortions}" class="w-16 border rounded px-2 py-1 text-xs" />
          </label>
        </div>

        <div class="space-y-2.5 lg:max-h-[72vh] overflow-y-auto pr-1">
          ${state.recipes.map(r => {
            const mult = scalePortions / (r.base_servings || 40);
            const isEd = editingRecipeId === r.id;
            return `
              <div class="border rounded-lg p-3 bg-slate-50">
                <div class="flex items-center justify-between gap-2">
                  <div class="font-bold text-xs">${r.name}</div>
                  <button data-edit-rec="${r.id}" class="text-[11px] font-semibold text-red-700 hover:underline">${isEd ? 'Done' : 'Link Stock'}</button>
                </div>
                <p class="text-[11px] text-slate-500 mb-2">${r.notes || ''}</p>
                <ul class="space-y-1 text-xs">
                  ${(r.ingredients || []).map((ing, idx) => {
                    const inv = state.inventory.find(i => i.id === ing.item_id);
                    const need = r2(Number(ing.qty) * mult);
                    const ok = !inv || inv.on_hand >= need;
                    return `
                      <li class="flex justify-between items-center gap-1">
                        <span class="truncate">${inv ? `${inv.name} <span class="text-[10px] text-slate-400">(${inv.zone})</span>` : ing.item_id}</span>
                        <span class="flex items-center gap-1.5 shrink-0">
                          <span class="font-semibold ${ok ? 'text-slate-700' : 'text-red-600'}">${need} ${ing.unit}</span>
                          ${isEd ? `<button data-del-ing="${r.id}:${idx}" class="text-red-600 font-bold px-1 hover:bg-red-100 rounded">×</button>` : ''}
                        </span>
                      </li>
                    `;
                  }).join('')}
                </ul>
                ${isEd ? `
                  <form data-add-ing-form="${r.id}" class="mt-2 pt-2 border-t flex gap-1 text-[11px]">
                    <select name="item_id" required class="border rounded px-1.5 py-1 flex-1 bg-white min-w-0">
                      ${state.inventory.map(i => `<option value="${i.id}">[${i.zone}] ${i.name} (${i.unit})</option>`).join('')}
                    </select>
                    <input name="qty" type="number" step="0.25" min="0.25" required placeholder="Qty/${r.base_servings || 40}" class="w-16 border rounded px-1.5 py-1 bg-white" />
                    <button type="submit" class="px-2 py-1 bg-slate-900 text-white font-bold rounded">+</button>
                  </form>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>
      </section>
    </div>
  `;

  el.querySelectorAll('[data-menu-sub]').forEach(b => b.onclick = () => { subTab = b.dataset.menuSub; renderMenu(el); });
  el.querySelectorAll('[data-month]').forEach(b => b.onclick = () => { monthFilter = b.dataset.month; renderMenu(el); });
  el.querySelector('#rec-scale').onchange = (e) => { scalePortions = Math.max(1, Number(e.target.value) || 40); renderMenu(el); };
  el.querySelector('#btn-toggle-add-menu').onclick = () => { showAddMenu = !showAddMenu; renderMenu(el); };
  el.querySelectorAll('[data-eod-date]').forEach(b => b.onclick = () => window.navigateTo('eod', { date: b.dataset.eodDate }));
  el.querySelectorAll('[data-edit-rec]').forEach(b => b.onclick = () => {
    editingRecipeId = editingRecipeId === b.dataset.editRec ? null : b.dataset.editRec;
    renderMenu(el);
  });

  el.querySelectorAll('[data-del-ing]').forEach(b => b.onclick = async () => {
    const [recId, idxStr] = b.dataset.delIng.split(':');
    const rec = state.recipes.find(r => r.id === recId);
    if (!rec) return;
    const next = (rec.ingredients || []).filter((_, i) => i !== Number(idxStr));
    try {
      await updateRecipeIngredients(recId, next);
      window.showToast('Removed ingredient link');
      renderMenu(el);
    } catch (err) { window.showToast(err.message, true); }
  });

  el.querySelectorAll('[data-add-ing-form]').forEach(f => {
    f.onsubmit = async (e) => {
      e.preventDefault();
      const recId = f.dataset.addIngForm;
      const rec = state.recipes.find(r => r.id === recId);
      const itemId = f.querySelector('[name="item_id"]').value;
      const qty = Number(f.querySelector('[name="qty"]').value);
      const inv = state.inventory.find(i => i.id === itemId);
      if (!rec || !inv || !qty) return;
      const next = [...(rec.ingredients || []), { item_id: inv.id, qty, unit: inv.unit }];
      try {
        await updateRecipeIngredients(recId, next);
        window.showToast(`Linked ${inv.name} (${inv.zone}) to ${rec.name}`);
        renderMenu(el);
      } catch (err) { window.showToast(err.message, true); }
    };
  });

  const addForm = el.querySelector('#add-menu-form');
  if (addForm) {
    addForm.onsubmit = async (e) => {
      e.preventDefault();
      const recipeId = el.querySelector('#nm-recipe').value || null;
      const rec = recipeId ? state.recipes.find(r => r.id === recipeId) : null;
      const customTitle = el.querySelector('#nm-title').value.trim();
      const status = el.querySelector('#nm-status').value;
      const title = customTitle || (rec ? rec.name : (status === 'CLOSED' ? 'Closed' : 'Leftovers'));
      const dt = el.querySelector('#nm-date').value;
      try {
        await addMenuDate({
          service_date: dt,
          recipe_id: status === 'CLOSED' ? null : recipeId,
          title,
          status,
          planned_portions: status === 'CLOSED' ? 0 : Number(el.querySelector('#nm-portions').value || 40)
        });
        monthFilter = dt.slice(0, 7);
        showAddMenu = false;
        window.showToast(`Scheduled ${dt} — PO suggestions updated!`);
        renderMenu(el);
      } catch (err) { window.showToast(err.message, true); }
    };
  }
}
