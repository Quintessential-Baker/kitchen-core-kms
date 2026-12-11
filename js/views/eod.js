import { state, saveEodEntry, getWeeklyOrderBannerInfo, dispatchVendorOrderEmail, r2, addDays } from '../state.js';

let selectedDate = null;

export function renderEod(el, targetDate = null) {
  const openDays = state.menu.filter(m => m.status !== 'CLOSED');
  if (targetDate) selectedDate = targetDate;
  if (!selectedDate) {
    const firstPlanned = openDays.find(m => m.status === 'PLANNED') || openDays[openDays.length - 1];
    selectedDate = firstPlanned ? firstPlanned.service_date : '';
  }

  const day = state.menu.find(m => m.service_date === selectedDate);
  const recipe = day?.recipe_id ? state.recipes.find(r => r.id === day.recipe_id) : null;
  const existingTx = state.transactions.filter(t => t.service_date === selectedDate);

  const cookedVal = day?.cooked_portions ?? day?.planned_portions ?? 40;
  const servedVal = day?.served_portions ?? cookedVal;
  const scale = cookedVal / (recipe?.base_servings || 40);

  const mainIngredients = (recipe?.ingredients || []).map(ing => {
    const inv = state.inventory.find(i => i.id === ing.item_id);
    const saved = existingTx.find(t => t.item_id === ing.item_id && t.tx_type === 'EOD_USE');
    return {
      item_id: ing.item_id,
      name: inv ? inv.name : ing.item_id,
      zone: inv ? inv.zone : '',
      unit: ing.unit,
      qty: saved ? Math.abs(saved.qty) : r2(ing.qty * scale)
    };
  });

  const orderInfo = selectedDate ? getWeeklyOrderBannerInfo(selectedDate) : null;
  const saladByStation = (bay) => state.inventory.filter(i => i.salad_bar_bay === bay);
  const txVal = (itemId, type) => {
    const t = existingTx.find(x => x.item_id === itemId && x.tx_type === type);
    return t ? Math.abs(t.qty) : '';
  };

  el.innerHTML = `
    <form id="eod-form" class="space-y-5 max-w-4xl mx-auto">
      <section class="bg-white border rounded-xl p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 class="font-bold text-base">End-of-Day (EOD) Entry — Past or Today</h2>
            <p class="text-xs text-slate-500">Inventory auto-deducts from Cooked portions across all 6 storage zones; Leftovers calculate from Cooked − Served.</p>
          </div>
          <select id="eod-date" class="border rounded px-3 py-2 text-sm font-semibold">
            ${openDays.map(d => `
              <option value="${d.service_date}" ${d.service_date === selectedDate ? 'selected' : ''}>
                ${d.service_date} — ${d.title} (${d.status})
              </option>
            `).join('')}
          </select>
        </div>

        <div class="grid sm:grid-cols-3 gap-3 pt-2">
          <div>
            <label class="block text-xs font-semibold mb-1">Portions Cooked</label>
            <input id="eod-cooked" type="number" min="0" value="${cookedVal}" class="w-full border rounded px-3 py-2 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">Patrons Served</label>
            <input id="eod-served" type="number" min="0" value="${servedVal}" class="w-full border rounded px-3 py-2 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1">EOD Notes</label>
            <input id="eod-notes" type="text" value="${day?.eod_notes || ''}" placeholder="e.g., Light turnout, saved pans" class="w-full border rounded px-3 py-2 text-sm" />
          </div>
        </div>

        <div class="border border-amber-200 bg-amber-50 rounded-lg p-3 mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <label class="flex items-center gap-2 font-semibold text-amber-900">
            <input id="eod-save-tag" type="checkbox" class="rounded" />
            Save leftovers (<span id="eod-left-preview">${Math.max(0, cookedVal - servedVal)}</span> portions) as 7-Day FIFO Day-Dot Tag (Use-By: ${addDays(selectedDate, 6)})
          </label>
          <select id="eod-tag-zone" class="border rounded px-2 py-1 text-xs bg-white">
            <option value="Walk-In Cooler">Walk-In Cooler (7 days)</option>
            <option value="Kitchen Cooler">Kitchen Cooler (7 days)</option>
            <option value="Walk-In Freezer">Walk-In Freezer (30 days)</option>
            <option value="Kitchen Freezer">Kitchen Freezer (30 days)</option>
          </select>
        </div>
      </section>

      <section class="bg-white border rounded-xl p-4 space-y-3">
        <h3 class="font-bold text-sm">1. Main Meal Ingredients Pulled (Auto-Deducted)</h3>
        ${mainIngredients.length ? `
          <div class="grid sm:grid-cols-2 gap-2.5">
            ${mainIngredients.map(m => `
              <div class="flex items-center justify-between border rounded-lg p-2.5 bg-slate-50">
                <div>
                  <div class="text-xs font-semibold">${m.name}</div>
                  <div class="text-[11px] text-slate-500">${m.zone ? `${m.zone} · ` : ''}${m.unit}</div>
                </div>
                <input type="number" step="0.25" min="0" data-main-item="${m.item_id}" data-base-qty="${r2((recipe?.ingredients?.find(x => x.item_id === m.item_id)?.qty || 0) / (recipe?.base_servings || 40))}" value="${m.qty}" class="w-20 border rounded px-2 py-1 text-xs text-right bg-white" />
              </div>
            `).join('')}
          </div>
        ` : `<p class="text-xs text-slate-500">No linked recipe on this date (Leftovers / Custom meal). Log any extra kitchen or Salad Bar pulls below.</p>`}

        <div class="pt-3 border-t grid sm:grid-cols-12 gap-2 items-end text-xs">
          <div class="sm:col-span-9">
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">Extra Kitchen Pull (Any Zone — Optional)</label>
            <select id="eod-extra-item" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white">
              <option value="">— None —</option>
              ${state.inventory.map(i => `<option value="${i.id}">[${i.zone}] ${i.name} (${i.on_hand} ${i.unit})</option>`).join('')}
            </select>
          </div>
          <div class="sm:col-span-3">
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">Extra Qty</label>
            <input id="eod-extra-qty" type="number" step="0.25" min="0" placeholder="0" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-right bg-white" />
          </div>
        </div>
      </section>

      <section class="bg-white border rounded-xl p-4 space-y-4">
        <div>
          <h3 class="font-bold text-sm">2. Salad Bar Usage &amp; Waste</h3>
          <p class="text-xs text-slate-500">Enter only items opened/restocked or wasted today (leave blank for 0).</p>
        </div>

        ${['Bay 1', 'Bay 2', 'Dressings'].map(bay => `
          <div>
            <h4 class="text-xs font-bold uppercase tracking-wide text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded mb-2">${bay}</h4>
            <div class="grid sm:grid-cols-2 gap-2">
              ${saladByStation(bay).map(item => `
                <div class="flex items-center justify-between gap-2 border rounded-lg p-2 text-xs">
                  <div class="min-w-0">
                    <div class="font-semibold truncate">${item.name}</div>
                    <div class="text-[11px] text-slate-500">${item.zone} · On hand: ${item.on_hand} ${item.unit}</div>
                  </div>
                  <div class="flex items-end gap-1.5 shrink-0">
                    <div>
                      <span class="block text-[10px] font-semibold text-slate-500 text-center">Used</span>
                      <input type="number" step="0.25" min="0" placeholder="0" data-sb-use="${item.id}" value="${txVal(item.id, 'SALAD_BAR_USE')}" class="w-16 border border-slate-300 rounded-md px-1.5 py-1 text-xs text-right bg-white" />
                    </div>
                    <div>
                      <span class="block text-[10px] font-semibold text-red-600 text-center">Waste</span>
                      <input type="number" step="0.25" min="0" placeholder="0" data-sb-waste="${item.id}" value="${txVal(item.id, 'WASTE')}" class="w-16 border border-red-200 rounded-md px-1.5 py-1 text-xs text-right bg-white" />
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        `).join('')}
      </section>

      ${orderInfo ? `
        <section class="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="font-bold text-sm text-amber-950">
                3. Weekly Order Reminder — Items Need Ordered
                ${orderInfo.shiftedEarly ? `<span class="ml-1.5 px-2 py-0.5 rounded bg-white text-[10px] font-bold text-red-700 border border-red-200">Holiday Shift (from Fri ${orderInfo.friday})</span>` : ''}
              </h3>
              <p class="text-xs text-amber-900/80">Today is this week's order day and these vendors still have items below Adaptive Par (not yet emailed this week):</p>
            </div>
            <button type="button" onclick="window.navigateTo('inventory')" class="text-xs font-bold text-amber-950 underline">Review Full PO →</button>
          </div>
          <div class="flex flex-wrap gap-2">
            ${orderInfo.pendingVendors.map(v => `
              <button type="button" data-eod-email-po="${v.vendor}" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-700 hover:bg-red-800 text-white shadow-sm">
                ✉ Email ${v.vendor} Order (${v.lines.length} items)
              </button>
            `).join('')}
          </div>
          <p class="text-[11px] text-amber-900/75">Opens the device's mail app pre-addressed to Amy Tebay &amp; Major Darlene Means. Tip: Save today's EOD first so today's usage is included in the order counts.</p>
        </section>
      ` : ''}

      <div class="flex items-center justify-between">
        <button type="button" onclick="window.navigateTo('temps')" class="text-xs font-semibold text-slate-600 underline">Log Temps &amp; Cleaning for This Day →</button>
        <button type="submit" class="px-5 py-2.5 bg-red-700 hover:bg-red-800 text-white text-sm font-bold rounded-lg shadow">
          Save EOD &amp; Recalculate Inventory + POs
        </button>
      </div>
    </form>
  `;

  const syncLeftovers = () => {
    const c = Number(el.querySelector('#eod-cooked').value || 0);
    const s = Number(el.querySelector('#eod-served').value || 0);
    const prev = el.querySelector('#eod-left-preview');
    if (prev) prev.textContent = String(Math.max(0, c - s));
  };
  el.querySelector('#eod-cooked').oninput = (e) => {
    const c = Math.max(0, Number(e.target.value || 0));
    el.querySelectorAll('[data-main-item]').forEach(inp => {
      const perPortion = Number(inp.dataset.baseQty || 0);
      if (perPortion > 0) inp.value = r2(perPortion * c);
    });
    syncLeftovers();
  };
  el.querySelector('#eod-served').oninput = syncLeftovers;

  el.querySelector('#eod-date').onchange = (e) => {
    selectedDate = e.target.value;
    renderEod(el, selectedDate);
  };

  el.querySelectorAll('[data-eod-email-po]').forEach(btn => {
    btn.onclick = async () => {
      const entry = orderInfo?.pendingVendors?.find(v => v.vendor === btn.dataset.eodEmailPo);
      if (!entry) return;
      await dispatchVendorOrderEmail(entry.vendor, entry.lines, orderInfo.upcomingCount);
      window.showToast(`Opened ${entry.vendor} order email & marked SENT for this week`);
      renderEod(el, selectedDate);
    };
  });

  el.querySelector('#eod-form').onsubmit = async (e) => {
    e.preventDefault();
    const cooked = Number(el.querySelector('#eod-cooked').value || 0);
    const served = Number(el.querySelector('#eod-served').value || 0);
    const left = Math.max(0, cooked - served);
    const txRows = [];

    el.querySelectorAll('[data-main-item]').forEach(inp => {
      const q = Number(inp.value);
      if (q > 0) txRows.push({ item_id: inp.dataset.mainItem, tx_type: 'EOD_USE', qty: q, note: day?.title || 'Main Meal' });
    });

    const extraId = el.querySelector('#eod-extra-item').value;
    const extraQty = Number(el.querySelector('#eod-extra-qty').value || 0);
    if (extraId && extraQty > 0) {
      txRows.push({ item_id: extraId, tx_type: 'EOD_USE', qty: extraQty, note: 'Extra Kitchen Pull' });
    }

    el.querySelectorAll('[data-sb-use]').forEach(inp => {
      const q = Number(inp.value);
      if (q > 0) txRows.push({ item_id: inp.dataset.sbUse, tx_type: 'SALAD_BAR_USE', qty: q, note: 'Salad Bar' });
    });
    el.querySelectorAll('[data-sb-waste]').forEach(inp => {
      const q = Number(inp.value);
      if (q > 0) txRows.push({ item_id: inp.dataset.sbWaste, tx_type: 'WASTE', qty: q, note: 'Salad Bar Waste' });
    });

    let leftoverTag = null;
    if (el.querySelector('#eod-save-tag').checked && left > 0) {
      const zone = el.querySelector('#eod-tag-zone').value;
      const shelfDays = zone.includes('Freezer') ? 30 : 6;
      leftoverTag = {
        item_name: day?.title || 'Cooked Leftovers',
        qty_label: `${left} portions`,
        category: 'Leftover',
        zone,
        prep_date: selectedDate,
        use_by_date: addDays(selectedDate, shelfDays),
        status: 'ACTIVE',
        initials: 'WC',
        notes: el.querySelector('#eod-notes').value.trim()
      };
    }

    try {
      await saveEodEntry({
        service_date: selectedDate,
        cooked_portions: cooked,
        served_portions: served,
        eod_notes: el.querySelector('#eod-notes').value.trim(),
        txRows,
        leftoverTag
      });
      window.showToast(leftoverTag ? `Saved EOD & created Leftover Tag for ${selectedDate}!` : `Saved EOD for ${selectedDate}!`);
      window.navigateTo(leftoverTag ? 'tags' : 'inventory');
    } catch (err) {
      window.showToast(err.message, true);
    }
  };
}
