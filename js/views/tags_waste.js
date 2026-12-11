import { state, addStorageTag, setTagStatus, logWasteItem, todayStr, addDays } from '../state.js';

let tagFilter = 'ACTIVE';

function buildLabelsPrintHtml(tags) {
  return `
    <div style="font-family: system-ui, sans-serif;">
      <div style="border-bottom: 3px solid #b91c1c; padding-bottom: 6px; margin-bottom: 12px; display: flex; justify-content: space-between;">
        <strong style="font-size: 16px;">Salvation Army Butler — Active FIFO Day-Dot Labels</strong>
        <span style="font-size: 11px; color: #475569;">Printed: ${todayStr()}</span>
      </div>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
        ${tags.map(t => `
          <div style="border: 2px solid #0f172a; border-radius: 6px; padding: 10px; font-size: 12px;">
            <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: #b91c1c;">${t.category} · ${t.zone}</div>
            <div style="font-size: 15px; font-weight: 800; margin: 2px 0;">${t.item_name}</div>
            <div><strong>Qty:</strong> ${t.qty_label} &nbsp;|&nbsp; <strong>By:</strong> ${t.initials || 'WC'}</div>
            <div style="margin-top: 4px; display: flex; justify-content: space-between; border-top: 1px solid #cbd5e1; padding-top: 4px;">
              <span><strong>Prepped:</strong> ${t.prep_date}</span>
              <span style="color: #b91c1c;"><strong>USE BY: ${t.use_by_date}</strong></span>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

export function renderTagsWaste(el) {
  const today = todayStr();
  const activeTags = state.tags.filter(t => t.status === 'ACTIVE');
  const shownTags = tagFilter === 'ACTIVE'
    ? activeTags
    : tagFilter === 'LEFTOVER'
      ? activeTags.filter(t => t.category === 'Leftover')
      : state.tags;

  const wasteLogs = state.transactions.filter(t => t.tx_type === 'WASTE').slice(0, 30);

  el.innerHTML = `
    <div class="grid lg:grid-cols-3 gap-5">
      <section class="lg:col-span-2 space-y-4">
        <div class="bg-white border rounded-xl p-4">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 class="font-bold text-base">Leftovers &amp; FIFO Day-Dot Tags</h2>
              <p class="text-xs text-slate-500">Sorted by earliest Use-By date. ServSafe max 7 days in cooler, 30 days in freezer.</p>
            </div>
            <div class="flex flex-wrap gap-1.5">
              ${[['ACTIVE', `Active (${activeTags.length})`], ['LEFTOVER', 'Leftovers Only'], ['ALL', 'History']].map(([val, lbl]) => `
                <button data-tag-filter="${val}" class="px-2.5 py-1 rounded text-xs font-semibold ${tagFilter === val ? 'bg-slate-900 text-white' : 'bg-slate-100'}">${lbl}</button>
              `).join('')}
              <button id="btn-print-labels" class="px-2.5 py-1 rounded text-xs font-semibold bg-slate-800 text-white hover:bg-slate-900">🖨 Print Labels</button>
            </div>
          </div>

          <div class="divide-y">
            ${shownTags.map(t => {
              const expired = t.status === 'ACTIVE' && t.use_by_date < today;
              const dueToday = t.status === 'ACTIVE' && t.use_by_date === today;
              const badge = t.status !== 'ACTIVE' ? 'bg-slate-200 text-slate-600'
                : expired ? 'bg-red-100 text-red-700'
                : dueToday ? 'bg-amber-100 text-amber-800'
                : 'bg-emerald-100 text-emerald-800';
              const statusText = t.status !== 'ACTIVE' ? t.status : expired ? 'EXPIRED' : dueToday ? 'USE TODAY' : `USE BY ${t.use_by_date}`;
              return `
                <div class="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div class="flex items-center gap-2">
                      <span class="font-bold text-sm">${t.item_name}</span>
                      <span class="px-2 py-0.5 rounded text-[10px] font-bold ${badge}">${statusText}</span>
                    </div>
                    <div class="text-xs text-slate-500">
                      ${t.qty_label} · ${t.category} · ${t.zone} · Prepped ${t.prep_date} (${t.initials || 'WC'})
                      ${t.notes ? ` · ${t.notes}` : ''}
                    </div>
                  </div>
                  ${t.status === 'ACTIVE' ? `
                    <div class="flex gap-1.5">
                      <button data-tag-done="${t.id}" class="px-2.5 py-1 rounded text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100">✓ Used</button>
                      <button data-tag-toss="${t.id}" class="px-2.5 py-1 rounded text-xs font-semibold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100">✕ Toss</button>
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('') || '<p class="text-xs text-slate-500 py-3">No tags in this view.</p>'}
          </div>
        </div>

        <form id="tag-form" class="bg-white border rounded-xl p-4 space-y-3">
          <h3 class="font-bold text-sm">+ Add Leftover / Day-Dot Tag</h3>
          <div class="grid sm:grid-cols-3 gap-2.5">
            <input id="tag-name" required placeholder="Item (e.g., Taco Meat, Salad Mix)" class="border rounded px-2.5 py-1.5 text-xs sm:col-span-2" />
            <input id="tag-qty" required placeholder="Qty (e.g., 15 portions, 2 pans)" class="border rounded px-2.5 py-1.5 text-xs" />
          </div>
          <div class="grid sm:grid-cols-4 gap-2.5">
            <select id="tag-cat" class="border rounded px-2 py-1.5 text-xs">
              <option value="Leftover">Leftover</option>
              <option value="Salad Bar">Salad Bar</option>
              <option value="Prepped">Prepped</option>
            </select>
            <select id="tag-zone" class="border rounded px-2 py-1.5 text-xs">
              <option value="Walk-In Cooler">Walk-In Cooler</option>
              <option value="Walk-In Freezer">Walk-In Freezer</option>
              <option value="Kitchen Cooler">Kitchen Cooler</option>
            </select>
            <input id="tag-prep" type="date" value="${today}" class="border rounded px-2 py-1.5 text-xs" />
            <input id="tag-init" value="WC" placeholder="Initials" class="border rounded px-2 py-1.5 text-xs" />
          </div>
          <button type="submit" class="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded">Save Day-Dot Tag</button>
        </form>
      </section>

      <section class="space-y-4">
        <form id="waste-form" class="bg-white border rounded-xl p-4 space-y-3">
          <div>
            <h2 class="font-bold text-base text-red-700">Log Waste / Spoilage ("Crack")</h2>
            <p class="text-xs text-slate-500">Immediately deducts from Living Inventory &amp; updates PO suggestions.</p>
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Inventory Item</label>
            <select id="waste-item" required class="w-full border rounded px-2.5 py-1.5 text-xs">
              ${state.inventory.map(i => `<option value="${i.id}">${i.name} (${i.on_hand} ${i.unit})</option>`).join('')}
            </select>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-xs font-semibold mb-1">Qty Lost</label>
              <input id="waste-qty" type="number" step="0.25" min="0.25" required placeholder="e.g., 1" class="w-full border rounded px-2.5 py-1.5 text-xs" />
            </div>
            <div>
              <label class="block text-xs font-semibold mb-1">Date</label>
              <input id="waste-date" type="date" value="${today}" class="w-full border rounded px-2.5 py-1.5 text-xs" />
            </div>
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Reason</label>
            <select id="waste-reason" class="w-full border rounded px-2.5 py-1.5 text-xs">
              <option value="Expired">Expired</option>
              <option value="Spoiled / Mold">Spoiled / Mold</option>
              <option value="Dropped / Crack">Dropped / Crack</option>
              <option value="Overcooked / Burned">Overcooked / Burned</option>
              <option value="Temp Excursion">Temp Excursion</option>
            </select>
          </div>
          <input id="waste-note" placeholder="Optional note" class="w-full border rounded px-2.5 py-1.5 text-xs" />
          <button type="submit" class="w-full py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-bold rounded">Log Waste &amp; Deduct Stock</button>
        </form>

        <div class="bg-white border rounded-xl p-4">
          <h3 class="font-bold text-sm mb-2">Recent Waste Ledger (${wasteLogs.length})</h3>
          <div class="divide-y max-h-72 overflow-y-auto text-xs">
            ${wasteLogs.map(w => {
              const inv = state.inventory.find(i => i.id === w.item_id);
              return `
                <div class="py-1.5 flex justify-between gap-2">
                  <div>
                    <div class="font-semibold">${inv ? inv.name : w.item_id}</div>
                    <div class="text-[11px] text-slate-500">${w.service_date} · ${w.note || 'Waste'}</div>
                  </div>
                  <span class="font-bold text-red-700 whitespace-nowrap">${w.qty} ${inv ? inv.unit : ''}</span>
                </div>
              `;
            }).join('') || '<p class="text-slate-500">No waste logged yet.</p>'}
          </div>
        </div>
      </section>
    </div>
  `;

  el.querySelectorAll('[data-tag-filter]').forEach(b => b.onclick = () => { tagFilter = b.dataset.tagFilter; renderTagsWaste(el); });
  el.querySelector('#btn-print-labels').onclick = () => window.printSheet(buildLabelsPrintHtml(activeTags));

  el.querySelectorAll('[data-tag-done]').forEach(b => b.onclick = async () => {
    await setTagStatus(b.dataset.tagDone, 'USED');
    window.showToast('Marked tag as Used');
    renderTagsWaste(el);
  });
  el.querySelectorAll('[data-tag-toss]').forEach(b => b.onclick = async () => {
    await setTagStatus(b.dataset.tagToss, 'TOSSED');
    window.showToast('Marked tag as Tossed');
    renderTagsWaste(el);
  });

  el.querySelector('#tag-form').onsubmit = async (e) => {
    e.preventDefault();
    const prep = el.querySelector('#tag-prep').value || today;
    const zone = el.querySelector('#tag-zone').value;
    const shelfDays = zone.includes('Freezer') ? 30 : 6;
    try {
      await addStorageTag({
        item_name: el.querySelector('#tag-name').value.trim(),
        qty_label: el.querySelector('#tag-qty').value.trim(),
        category: el.querySelector('#tag-cat').value,
        zone,
        prep_date: prep,
        use_by_date: addDays(prep, shelfDays),
        status: 'ACTIVE',
        initials: el.querySelector('#tag-init').value.trim() || 'WC'
      });
      window.showToast('Added Day-Dot tag!');
      renderTagsWaste(el);
    } catch (err) { window.showToast(err.message, true); }
  };

  el.querySelector('#waste-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await logWasteItem({
        service_date: el.querySelector('#waste-date').value,
        item_id: el.querySelector('#waste-item').value,
        qty: Number(el.querySelector('#waste-qty').value),
        reason: el.querySelector('#waste-reason').value,
        note: el.querySelector('#waste-note').value.trim()
      });
      window.showToast('Waste logged & inventory updated!');
      renderTagsWaste(el);
    } catch (err) { window.showToast(err.message, true); }
  };
}
