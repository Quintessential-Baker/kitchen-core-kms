import { state, r2, addMenuDate } from '../state.js';

let monthFilter = '2026-12';
let scalePortions = 40;
let showAddMenu = false;

export function renderMenu(el) {
  const days = state.menu.filter(m => !monthFilter || m.service_date.startsWith(monthFilter));

  el.innerHTML = `
    <div class="grid lg:grid-cols-3 gap-5">
      <section class="lg:col-span-2 bg-white border rounded-xl p-4">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 class="font-bold text-base">Service Menu Calendar</h2>
          <div class="flex flex-wrap gap-1.5">
            ${[['2026-11', 'Nov 2026'], ['2026-12', 'Dec 2026'], ['2027-01', 'Jan 2027'], ['', 'All']].map(([val, lbl]) => `
              <button data-month="${val}" class="px-2.5 py-1 rounded text-xs font-semibold ${monthFilter === val ? 'bg-slate-900 text-white' : 'bg-slate-100'}">${lbl}</button>
            `).join('')}
            <button id="btn-toggle-add-menu" class="px-2.5 py-1 rounded text-xs font-bold bg-red-700 text-white hover:bg-red-800">${showAddMenu ? 'Close' : '+ Add Date'}</button>
          </div>
        </div>

        ${showAddMenu ? `
          <form id="add-menu-form" class="border rounded-lg p-3 mb-4 bg-slate-50 grid sm:grid-cols-4 gap-2 text-xs">
            <input id="nm-date" type="date" required value="2027-01-04" class="border rounded px-2 py-1.5 bg-white" />
            <select id="nm-recipe" class="border rounded px-2 py-1.5 bg-white sm:col-span-2">
              <option value="">— Custom Meal / Leftovers / Closed —</option>
              ${state.recipes.map(r => `<option value="${r.id}">${r.name}</option>`).join('')}
            </select>
            <input id="nm-portions" type="number" min="0" value="40" placeholder="Portions" class="border rounded px-2 py-1.5 bg-white" />
            <input id="nm-title" placeholder="Custom Title (optional if recipe picked)" class="border rounded px-2 py-1.5 bg-white sm:col-span-2" />
            <select id="nm-status" class="border rounded px-2 py-1.5 bg-white">
              <option value="PLANNED">PLANNED</option>
              <option value="CLOSED">CLOSED</option>
            </select>
            <button type="submit" class="py-1.5 bg-slate-900 text-white font-bold rounded hover:bg-slate-800">Save Date</button>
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
          }).join('') || '<p class="text-xs text-slate-500 py-4">No dates scheduled in this month yet. Click <strong>+ Add Date</strong> above.</p>'}
        </div>
      </section>

      <section class="bg-white border rounded-xl p-4 space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="font-bold text-base">Recipe Scaler</h2>
          <label class="text-xs font-semibold flex items-center gap-1.5">
            Portions:
            <input id="rec-scale" type="number" min="10" max="200" step="5" value="${scalePortions}" class="w-16 border rounded px-2 py-1 text-xs" />
          </label>
        </div>

        <div class="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
          ${state.recipes.map(r => {
            const mult = scalePortions / (r.base_servings || 40);
            return `
              <div class="border rounded-lg p-3 bg-slate-50">
                <div class="font-bold text-xs">${r.name}</div>
                <p class="text-[11px] text-slate-500 mb-2">${r.notes || ''}</p>
                <ul class="space-y-1 text-xs">
                  ${(r.ingredients || []).map(ing => {
                    const inv = state.inventory.find(i => i.id === ing.item_id);
                    const need = r2(Number(ing.qty) * mult);
                    const ok = !inv || inv.on_hand >= need;
                    return `
                      <li class="flex justify-between">
                        <span>${inv ? inv.name : ing.item_id}</span>
                        <span class="font-semibold ${ok ? 'text-slate-700' : 'text-red-600'}">${need} ${ing.unit}</span>
                      </li>
                    `;
                  }).join('')}
                </ul>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    </div>
  `;

  el.querySelectorAll('[data-month]').forEach(b => b.onclick = () => { monthFilter = b.dataset.month; renderMenu(el); });
  el.querySelector('#rec-scale').onchange = (e) => { scalePortions = Math.max(1, Number(e.target.value) || 40); renderMenu(el); };
  el.querySelector('#btn-toggle-add-menu').onclick = () => { showAddMenu = !showAddMenu; renderMenu(el); };
  el.querySelectorAll('[data-eod-date]').forEach(b => b.onclick = () => window.navigateTo('eod', { date: b.dataset.eodDate }));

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
