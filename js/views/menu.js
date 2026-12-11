import { state, r2 } from '../state.js';

let monthFilter = '2026-12';
let scalePortions = 40;

export function renderMenu(el) {
  const days = state.menu.filter(m => !monthFilter || m.service_date.startsWith(monthFilter));

  el.innerHTML = `
    <div class="grid lg:grid-cols-3 gap-5">
      <section class="lg:col-span-2 bg-white border rounded-xl p-4">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 class="font-bold text-base">Service Menu Calendar</h2>
          <div class="flex gap-1.5">
            ${[['2026-11', 'Nov 2026'], ['2026-12', 'Dec 2026'], ['', 'All']].map(([val, lbl]) => `
              <button data-month="${val}" class="px-2.5 py-1 rounded text-xs font-semibold ${monthFilter === val ? 'bg-slate-900 text-white' : 'bg-slate-100'}">${lbl}</button>
            `).join('')}
          </div>
        </div>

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
          }).join('')}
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
  el.querySelectorAll('[data-eod-date]').forEach(b => b.onclick = () => window.navigateTo('eod', { date: b.dataset.eodDate }));
}
