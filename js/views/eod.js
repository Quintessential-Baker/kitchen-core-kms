import {
  state, saveEodEntry, getWeeklyOrderBannerInfo, dispatchVendorOrderEmail,
  getActiveSaladPan, computeLearnedSaladBarRates, r2, addDays
} from '../state.js';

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

  const drinkOrder = ['KC-103', 'KC-102', 'KC-114', 'KC-115', 'KD-101'];
  const drinkItems = state.inventory
    .filter(i => drinkOrder.includes(i.id) || /carton|coffee/i.test(`${i.name} ${i.unit}`))
    .sort((a, b) => {
      const ia = drinkOrder.indexOf(a.id);
      const ib = drinkOrder.indexOf(b.id);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

  const getActiveDrinkExp = (itemName) => {
    const tag = state.tags.find(t => t.status === 'ACTIVE' && t.category === 'Beverage Carton' && t.item_name === itemName);
    return tag ? tag.use_by_date : '';
  };

  const learnedSalad = computeLearnedSaladBarRates();
  const savedPanDay = state.settings?.salad_bar_pan_history?.[selectedDate] || {};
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
          <select id="eod-date" class="border border-slate-300 rounded-lg px-3 py-2 text-sm font-semibold bg-white">
            ${openDays.map(d => `
              <option value="${d.service_date}" ${d.service_date === selectedDate ? 'selected' : ''}>
                ${d.service_date} — ${d.title} (${d.status})
              </option>
            `).join('')}
          </select>
        </div>

        <div class="grid sm:grid-cols-3 gap-3 pt-2">
          <div>
            <label class="block text-xs font-semibold mb-1 text-slate-700">Portions Cooked</label>
            <input id="eod-cooked" type="number" min="0" value="${cookedVal}" class="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1 text-slate-700">Patrons Served</label>
            <input id="eod-served" type="number" min="0" value="${servedVal}" class="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm" />
          </div>
          <div>
            <label class="block text-xs font-semibold mb-1 text-slate-700">EOD Notes</label>
            <input id="eod-notes" type="text" value="${day?.eod_notes || ''}" placeholder="e.g., Light turnout, saved pans" class="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm" />
          </div>
        </div>

        <div class="border border-amber-200 bg-amber-50 rounded-lg p-3 mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <label class="flex items-center gap-2 font-semibold text-amber-900">
            <input id="eod-save-tag" type="checkbox" class="rounded" />
            Save leftovers (<span id="eod-left-preview">${Math.max(0, cookedVal - servedVal)}</span> portions) as 7-Day FIFO Day-Dot Tag (Use-By: ${addDays(selectedDate, 6)})
          </label>
          <select id="eod-tag-zone" class="border border-slate-300 rounded-md px-2 py-1 text-xs bg-white">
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
                <input type="number" step="0.25" min="0" data-main-item="${m.item_id}" data-base-qty="${r2((recipe?.ingredients?.find(x => x.item_id === m.item_id)?.qty || 0) / (recipe?.base_servings || 40))}" value="${m.qty}" class="w-20 border border-slate-300 rounded-md px-2 py-1 text-xs text-right bg-white" />
              </div>
            `).join('')}
          </div>
        ` : `<p class="text-xs text-slate-500">No linked recipe on this date (Leftovers / Custom meal). Log any extra kitchen, drink, or Salad Bar pulls below.</p>`}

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

      <section class="bg-white border rounded-xl p-4 space-y-3">
        <div>
          <h3 class="font-bold text-sm">2. Drinks &amp; Beverage Cartons (Usage, Waste &amp; Carton Dates)</h3>
          <p class="text-xs text-slate-500">Log cartons served/expired and keep the earliest carton Sell-By date current for FIFO alerts. (Water: tap/pitcher — no stock deduction.)</p>
        </div>

        <div class="space-y-2">
          ${drinkItems.map(item => {
            const exp = getActiveDrinkExp(item.name);
            const isCarton = /carton|milk|lemonade|tea/i.test(`${item.name} ${item.unit}`);
            const expired = exp && exp < selectedDate;
            const soon = exp && !expired && exp <= addDays(selectedDate, 2);
            const expBadge = expired
              ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold">EXPIRED (${exp})</span>`
              : soon
              ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">EXPIRES SOON (${exp})</span>`
              : '';
            return `
              <div class="flex flex-wrap items-center justify-between gap-2 border rounded-lg p-2.5 bg-slate-50/70 text-xs">
                <div class="min-w-[180px] flex-1">
                  <div class="font-semibold text-slate-900">${item.name}${expBadge}</div>
                  <div class="text-[11px] text-slate-500">${item.zone} · ${item.vendor} · On hand: <strong>${item.on_hand} ${item.unit}</strong></div>
                </div>
                <div class="flex flex-wrap items-end gap-2">
                  <div>
                    <span class="block text-[10px] font-semibold text-slate-500 text-center">Used</span>
                    <input type="number" step="1" min="0" placeholder="0" data-drink-use="${item.id}" value="${txVal(item.id, 'EOD_USE')}" class="w-16 border border-slate-300 rounded-md px-1.5 py-1 text-xs text-right bg-white" />
                  </div>
                  <div>
                    <span class="block text-[10px] font-semibold text-red-600 text-center">Waste/Exp</span>
                    <input type="number" step="1" min="0" placeholder="0" data-drink-waste="${item.id}" value="${txVal(item.id, 'WASTE')}" class="w-16 border border-red-200 rounded-md px-1.5 py-1 text-xs text-right bg-white" />
                  </div>
                  ${isCarton ? `
                    <div>
                      <span class="block text-[10px] font-semibold text-blue-700">Earliest Carton Exp.</span>
                      <input type="date" data-drink-exp="${item.id}" value="${exp}" class="border border-slate-300 rounded-md px-2 py-1 text-xs bg-white" />
                    </div>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <section class="bg-white border rounded-xl p-4 space-y-4">
        <div>
          <h3 class="font-bold text-sm">3. Salad Bar — Day-to-Day Pan Carryover, Opened &amp; Discards</h3>
          <p class="text-xs text-slate-500">Record new packages <strong>Opened</strong> from storage, <strong>Approx Left</strong> in the pan to carry over to tomorrow, or tap <strong>Toss</strong> when discarded. Daily usage learns automatically.</p>
        </div>

        ${['Bay 1', 'Bay 2', 'Dressings'].map(bay => `
          <div>
            <h4 class="text-xs font-bold uppercase tracking-wide text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded mb-2">${bay}</h4>
            <div class="space-y-2">
              ${saladByStation(bay).map(item => {
                const pan = getActiveSaladPan(item.name);
                const saved = savedPanDay[item.id];
                const learned = learnedSalad[item.id];
                const prevQty = saved ? saved.prevLeft : (pan ? pan.qty : 0);
                const openVal = txVal(item.id, 'SALAD_BAR_USE');
                const leftVal = saved ? saved.endLeft : (pan ? pan.qty : '');
                const discVal = saved && saved.discarded > 0 ? saved.discarded : '';
                const panExpired = pan && pan.use_by_date < selectedDate;
                const panSoon = pan && !panExpired && pan.use_by_date <= addDays(selectedDate, 1);
                const panBadge = pan
                  ? `<span class="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${panExpired ? 'bg-red-100 text-red-700' : panSoon ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'}">In Pan: ${pan.qty} ${item.unit} · Use by ${pan.use_by_date}</span>`
                  : '';
                const learnBadge = learned && learned.daysTracked > 0
                  ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">🧠 ~${learned.avgPerDay}/day</span>`
                  : '';
                return `
                  <div class="flex flex-wrap items-center justify-between gap-2 border rounded-lg p-2.5 ${pan ? 'bg-blue-50/35 border-blue-200/80' : 'bg-white'} text-xs" data-sb-row="${item.id}" data-prev-left="${prevQty}">
                    <div class="min-w-[190px] flex-1">
                      <div class="font-semibold text-slate-900">${item.name}${panBadge}${learnBadge}</div>
                      <div class="text-[11px] text-slate-500">${item.zone} · Storage On Hand: <strong>${item.on_hand} ${item.unit}</strong></div>
                    </div>
                    <div class="flex flex-wrap items-end gap-1.5 shrink-0">
                      <div>
                        <span class="block text-[10px] font-semibold text-slate-500 text-center">Opened</span>
                        <input type="number" step="0.25" min="0" placeholder="0" data-sb-open="${item.id}" value="${openVal}" class="w-16 border border-slate-300 rounded-md px-1.5 py-1 text-xs text-right bg-white" />
                      </div>
                      <div>
                        <span class="block text-[10px] font-semibold text-blue-700 text-center">Approx Left</span>
                        <input type="number" step="0.25" min="0" placeholder="—" data-sb-left="${item.id}" value="${leftVal}" class="w-20 border border-blue-300 rounded-md px-1.5 py-1 text-xs text-right bg-white font-semibold" />
                      </div>
                      <div>
                        <span class="block text-[10px] font-semibold text-red-600 text-center">Discarded</span>
                        <input type="number" step="0.25" min="0" placeholder="0" data-sb-discard="${item.id}" value="${discVal}" class="w-16 border border-red-200 rounded-md px-1.5 py-1 text-xs text-right bg-white" />
                      </div>
                      ${prevQty > 0 ? `<button type="button" data-sb-toss="${item.id}" data-toss-qty="${prevQty}" class="px-2 py-1 rounded-md text-[11px] font-bold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100">Toss</button>` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        `).join('')}
      </section>

      ${orderInfo ? `
        <section class="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="font-bold text-sm text-amber-950">
                4. Weekly Order Reminder — Items Need Ordered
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

  el.querySelectorAll('[data-sb-toss]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.sbToss;
      const qty = Number(btn.dataset.tossQty || 0);
      const leftInp = el.querySelector(`[data-sb-left="${id}"]`);
      const discInp = el.querySelector(`[data-sb-discard="${id}"]`);
      if (discInp) discInp.value = String(qty);
      if (leftInp) leftInp.value = '0';
      window.showToast('Marked pan for discard — click Save EOD to finalize');
    };
  });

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
    const beverageTags = [];
    const saladPanUpdates = [];

    el.querySelectorAll('[data-main-item]').forEach(inp => {
      const q = Number(inp.value);
      if (q > 0) txRows.push({ item_id: inp.dataset.mainItem, tx_type: 'EOD_USE', qty: q, note: day?.title || 'Main Meal' });
    });

    const extraId = el.querySelector('#eod-extra-item').value;
    const extraQty = Number(el.querySelector('#eod-extra-qty').value || 0);
    if (extraId && extraQty > 0) {
      txRows.push({ item_id: extraId, tx_type: 'EOD_USE', qty: extraQty, note: 'Extra Kitchen Pull' });
    }

    el.querySelectorAll('[data-drink-use]').forEach(inp => {
      const q = Number(inp.value);
      if (q > 0) txRows.push({ item_id: inp.dataset.drinkUse, tx_type: 'EOD_USE', qty: q, note: 'Daily Drinks Service' });
    });
    el.querySelectorAll('[data-drink-waste]').forEach(inp => {
      const q = Number(inp.value);
      if (q > 0) txRows.push({ item_id: inp.dataset.drinkWaste, tx_type: 'WASTE', qty: q, note: 'Drink Carton Waste/Expired' });
    });
    el.querySelectorAll('[data-drink-exp]').forEach(inp => {
      const expDate = inp.value;
      if (!expDate) return;
      const item = state.inventory.find(i => i.id === inp.dataset.drinkExp);
      if (!item) return;
      const usedQ = Number(el.querySelector(`[data-drink-use="${item.id}"]`)?.value || 0);
      const wasteQ = Number(el.querySelector(`[data-drink-waste="${item.id}"]`)?.value || 0);
      const estRem = Math.max(0, r2(Number(item.on_hand || 0) - usedQ - wasteQ));
      beverageTags.push({
        item_name: item.name,
        qty_label: `${estRem} ${item.unit}`,
        category: 'Beverage Carton',
        zone: item.zone,
        prep_date: selectedDate,
        use_by_date: expDate,
        status: 'ACTIVE',
        initials: 'WC',
        notes: 'Tracked via EOD Drinks Check'
      });
    });

    el.querySelectorAll('[data-sb-row]').forEach(row => {
      const id = row.dataset.sbRow;
      const item = state.inventory.find(i => i.id === id);
      if (!item) return;
      const prevLeft = Number(row.dataset.prevLeft || 0);
      const openVal = Number(row.querySelector(`[data-sb-open="${id}"]`)?.value || 0);
      const leftRaw = row.querySelector(`[data-sb-left="${id}"]`)?.value ?? '';
      const discVal = Number(row.querySelector(`[data-sb-discard="${id}"]`)?.value || 0);
      const endLeft = leftRaw === '' ? 0 : Math.max(0, Number(leftRaw));

      if (openVal > 0) {
        txRows.push({ item_id: id, tx_type: 'SALAD_BAR_USE', qty: openVal, note: 'Salad Bar Opened' });
      }
      if (openVal > 0 || discVal > 0 || leftRaw !== '' || prevLeft > 0) {
        const consumed = Math.max(0, r2(prevLeft + openVal - endLeft - discVal));
        const shelfDays = item.salad_bar_bay === 'Dressings' ? 7 : 3;
        saladPanUpdates.push({
          item_id: item.id,
          item_name: item.name,
          unit: item.unit,
          zone: item.zone,
          prevLeft,
          opened: openVal,
          endLeft,
          discarded: discVal,
          consumed,
          patrons: served || cooked || 40,
          use_by_date: addDays(selectedDate, shelfDays)
        });
      }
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
        leftoverTag,
        beverageTags,
        saladPanUpdates
      });
      window.showToast(`Saved EOD, Salad Bar Pans & Carton Dates for ${selectedDate}!`);
      window.navigateTo(leftoverTag ? 'tags' : 'inventory');
    } catch (err) {
      window.showToast(err.message, true);
    }
  };
}
