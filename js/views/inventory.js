import { state, computePoSuggestions, logDelivery, updateBaseline, updateItemZone, saveDraftPO, addInventoryItem, todayStr } from '../state.js';

const ZONES = [
  'Walk-In Cooler',
  'Walk-In Freezer',
  'Stockroom',
  'Kitchen Cooler',
  'Kitchen Freezer',
  'Kitchen Dry Goods'
];

let activeFilter = 'ALL';
let searchTerm = '';
let showAddForm = false;

function buildPoPrintHtml(vendor, lines, upcomingCount) {
  return `
    <div style="font-family: system-ui, sans-serif;">
      <div style="border-bottom: 3px solid #b91c1c; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end;">
        <div>
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #b91c1c;">The Salvation Army · Butler, PA (313 W. Cunningham St.)</div>
          <h1 style="font-size: 18px; font-weight: 800; margin: 2px 0 0;">Purchase Order Requisition — ${vendor}</h1>
        </div>
        <div style="text-align: right; font-size: 11px; color: #475569;">
          <div><strong>Date:</strong> ${todayStr()}</div>
          <div><strong>Covers:</strong> ${upcomingCount} Upcoming Service Days</div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width: 11%;">SKU</th>
            <th style="width: 31%;">Item</th>
            <th style="width: 12%;">On Hand</th>
            <th style="width: 12%;">Adaptive Par</th>
            <th style="width: 14%;">Driver</th>
            <th style="width: 14%;">Order Qty</th>
            <th style="width: 6%;">Rec'd</th>
          </tr>
        </thead>
        <tbody>
          ${lines.map(l => `
            <tr>
              <td style="font-family: monospace;">${l.id}</td>
              <td><strong>${l.name}</strong>${l.salad_bar_bay ? ` <span style="font-size:10px;color:#047857;">(${l.salad_bar_bay})</span>` : ''}</td>
              <td>${l.on_hand} ${l.unit}</td>
              <td>${l.par}</td>
              <td>${l.reason}</td>
              <td style="font-weight: 800; color: #b91c1c;">${l.orderQty} ${l.unit}</td>
              <td style="text-align: center;">☐</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div style="margin-top: 22px; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; font-size: 11px;">
        <div>Prepared By: _______________________</div>
        <div>Approved By: _______________________</div>
        <div>Date Ordered: ______________________</div>
      </div>
    </div>
  `;
}

export function renderInventory(el) {
  const po = computePoSuggestions();
  const ap = po.adaptiveByItem;
  const lowCount = state.inventory.filter(i => {
    const target = ap[i.id]?.adaptivePar || 0;
    return target > 0 && Number(i.on_hand) < target;
  }).length;
  const outCount = state.inventory.filter(i => Number(i.on_hand) <= 0).length;

  const filtered = state.inventory.filter(i => {
    const matchText = !searchTerm || `${i.name} ${i.id} ${i.vendor} ${i.zone}`.toLowerCase().includes(searchTerm.toLowerCase());
    if (!matchText) return false;
    if (activeFilter === 'ALL') return true;
    if (activeFilter === 'LOW') {
      const target = ap[i.id]?.adaptivePar || 0;
      return Number(i.on_hand) <= 0 || (target > 0 && Number(i.on_hand) < target);
    }
    if (activeFilter === 'SALAD') return Boolean(i.salad_bar_bay);
    return i.zone === activeFilter;
  });

  el.innerHTML = `
    <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
      <div class="bg-white border rounded-xl p-3">
        <div class="text-xs text-slate-500">Total Tracked Items</div>
        <div class="text-2xl font-bold">${state.inventory.length}</div>
      </div>
      <div class="bg-white border rounded-xl p-3">
        <div class="text-xs text-slate-500">Needs Restock (&lt; Adaptive Par)</div>
        <div class="text-2xl font-bold text-amber-600">${lowCount}</div>
      </div>
      <div class="bg-white border rounded-xl p-3">
        <div class="text-xs text-slate-500">Out of Stock</div>
        <div class="text-2xl font-bold text-red-600">${outCount}</div>
      </div>
      <div class="bg-white border rounded-xl p-3">
        <div class="text-xs text-slate-500">Upcoming Planned Days</div>
        <div class="text-2xl font-bold text-slate-800">${po.upcomingCount}</div>
      </div>
    </div>

    <section class="bg-white border rounded-xl p-4 mb-5">
      <div class="mb-3">
        <h2 class="font-bold text-base">Learning Adaptive PO Suggestions</h2>
        <p class="text-xs text-slate-500">Only suggests items needed for upcoming Planned Menus, verified 30-day usage burn, or locked Manual Pars (unused items auto-zero).</p>
      </div>
      <div class="grid md:grid-cols-2 gap-4">
        ${Object.entries(po.byVendor).map(([vendor, lines]) => `
          <div class="border rounded-lg p-3 bg-slate-50">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 class="font-bold text-sm">${vendor} (${lines.length} items)</h3>
              <div class="flex gap-1.5">
                <button data-print-po="${vendor}" class="px-2.5 py-1 text-xs font-semibold bg-slate-800 text-white rounded hover:bg-slate-900">🖨 Print PO</button>
                <button data-save-po="${vendor}" class="px-2.5 py-1 text-xs font-semibold bg-red-700 text-white rounded hover:bg-red-800">Save Draft PO</button>
              </div>
            </div>
            <div class="max-h-56 overflow-y-auto divide-y text-xs">
              ${lines.map(l => `
                <div class="py-1.5 flex items-center justify-between gap-2">
                  <div>
                    <span class="font-semibold">${l.name}</span>
                    <span class="ml-1 px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-semibold">${l.reason}</span>
                    ${l.salad_bar_bay ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px]">${l.salad_bar_bay}</span>` : ''}
                    <div class="text-slate-500">On hand: ${l.on_hand} · Adaptive Par: ${l.par} · Menu: ${l.plannedNeed} · 30d Burn: ${l.burnNeed}</div>
                  </div>
                  <span class="font-bold text-red-700 whitespace-nowrap">Order ${l.orderQty} ${l.unit}</span>
                </div>
              `).join('')}
            </div>
          </div>
        `).join('') || '<p class="text-sm text-emerald-700">All active and planned items are covered—no orders needed right now.</p>'}
      </div>
    </section>

    <section class="bg-white border rounded-xl p-4">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div class="flex flex-wrap gap-1.5">
          ${[
            ['ALL', 'All'],
            ['Walk-In Cooler', 'Walk-In Cooler'],
            ['Walk-In Freezer', 'Walk-In Freezer'],
            ['Stockroom', 'Stockroom'],
            ['Kitchen Cooler', 'Kitchen Cooler'],
            ['Kitchen Freezer', 'Kitchen Freezer'],
            ['Kitchen Dry Goods', 'Kitchen Dry'],
            ['SALAD', '🥗 Salad Bar'],
            ['LOW', 'Low / Out']
          ].map(([val, label]) => `
            <button data-filter="${val}" class="px-2.5 py-1 rounded text-xs font-semibold ${activeFilter === val ? 'bg-slate-900 text-white' : 'bg-slate-100 hover:bg-slate-200'}">${label}</button>
          `).join('')}
        </div>
        <div class="flex items-center gap-2">
          <input id="inv-search" type="search" value="${searchTerm}" placeholder="Search item, SKU, zone…" class="border rounded px-3 py-1.5 text-xs w-44" />
          <button id="btn-toggle-add-item" class="px-3 py-1.5 rounded text-xs font-bold bg-red-700 text-white hover:bg-red-800">${showAddForm ? 'Close' : '+ New Item'}</button>
        </div>
      </div>

      ${showAddForm ? `
        <form id="add-item-form" class="border rounded-lg p-3 mb-4 bg-slate-50 grid sm:grid-cols-4 gap-2 text-xs">
          <input id="ni-id" required placeholder="SKU / ID (e.g., KC-101)" class="border rounded px-2 py-1.5 bg-white" />
          <input id="ni-name" required placeholder="Item Name" class="border rounded px-2 py-1.5 bg-white sm:col-span-2" />
          <input id="ni-unit" required placeholder="Unit (cases, cans, bags, tubs)" class="border rounded px-2 py-1.5 bg-white" />
          <select id="ni-zone" class="border rounded px-2 py-1.5 bg-white">
            ${ZONES.map(z => `<option value="${z}">${z}</option>`).join('')}
          </select>
          <select id="ni-vendor" class="border rounded px-2 py-1.5 bg-white">
            <option value="Jordan Banana">Jordan Banana</option>
            <option value="Marberger Dairy">Marberger Dairy</option>
          </select>
          <input id="ni-qty" type="number" step="0.25" min="0" value="0" placeholder="On Hand" class="border rounded px-2 py-1.5 bg-white" />
          <input id="ni-par" type="number" step="0.25" min="0" value="0" placeholder="Manual Par (0 = Auto)" class="border rounded px-2 py-1.5 bg-white" />
          <select id="ni-bay" class="border rounded px-2 py-1.5 bg-white sm:col-span-2">
            <option value="">Not a Salad Bar item</option>
            <option value="Bay 1">Salad Bar: Bay 1</option>
            <option value="Bay 2">Salad Bar: Bay 2</option>
            <option value="Dressings">Salad Bar: Dressings</option>
          </select>
          <button type="submit" class="sm:col-span-2 py-1.5 bg-slate-900 text-white font-bold rounded hover:bg-slate-800">Save New Inventory Item</button>
        </form>
      ` : ''}

      <div class="overflow-x-auto">
        <table class="w-full text-xs text-left">
          <thead class="bg-slate-100 text-slate-600 uppercase">
            <tr>
              <th class="p-2">Item</th>
              <th class="p-2">Storage Zone</th>
              <th class="p-2">On Hand</th>
              <th class="p-2">Adaptive Par</th>
              <th class="p-2">Status</th>
              <th class="p-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y">
            ${filtered.map(item => {
              const info = ap[item.id] || { adaptivePar: 0, isLocked: false, reason: 'Unused' };
              const status = item.on_hand <= 0 ? 'OUT' : (info.adaptivePar > 0 && item.on_hand < info.adaptivePar) ? 'LOW' : 'OK';
              const badge = status === 'OUT' ? 'bg-red-100 text-red-700' : status === 'LOW' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700';
              return `
                <tr class="hover:bg-slate-50">
                  <td class="p-2">
                    <div class="font-semibold">${item.name}</div>
                    <div class="text-[11px] text-slate-500">${item.id} · ${item.vendor}</div>
                  </td>
                  <td class="p-2">
                    <select data-move-zone="${item.id}" class="border rounded px-1.5 py-0.5 text-[11px] bg-white">
                      ${ZONES.map(z => `<option value="${z}" ${item.zone === z ? 'selected' : ''}>${z}</option>`).join('')}
                    </select>
                    ${item.salad_bar_bay ? `<span class="inline-block ml-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">${item.salad_bar_bay}</span>` : ''}
                  </td>
                  <td class="p-2 font-bold">${item.on_hand} ${item.unit}</td>
                  <td class="p-2">
                    <span class="font-semibold">${info.adaptivePar} ${item.unit}</span>
                    <span class="ml-1 px-1.5 py-0.5 rounded text-[10px] ${info.isLocked ? 'bg-slate-200 text-slate-700' : 'bg-blue-50 text-blue-700'}">${info.isLocked ? 'Locked' : 'Auto'}</span>
                  </td>
                  <td class="p-2"><span class="px-2 py-0.5 rounded font-bold text-[10px] ${badge}">${status}</span></td>
                  <td class="p-2 text-right space-x-1 whitespace-nowrap">
                    <button data-receive="${item.id}" class="px-2 py-1 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100">+ Receive</button>
                    <button data-edit="${item.id}" class="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200">Edit Base/Par</button>
                  </td>
                </tr>
              `;
            }).join('') || '<tr><td colspan="6" class="p-4 text-center text-slate-500">No items in this zone yet. Use <strong>+ New Item</strong> or move an item here with the zone dropdown.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>
  `;

  el.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { activeFilter = b.dataset.filter; renderInventory(el); });
  el.querySelector('#inv-search').oninput = (e) => { searchTerm = e.target.value; renderInventory(el); };
  el.querySelector('#btn-toggle-add-item').onclick = () => { showAddForm = !showAddForm; renderInventory(el); };

  el.querySelectorAll('[data-move-zone]').forEach(sel => {
    sel.onchange = async () => {
      try {
        await updateItemZone(sel.dataset.moveZone, sel.value);
        window.showToast(`Moved item to ${sel.value}`);
        renderInventory(el);
      } catch (err) { window.showToast(err.message, true); }
    };
  });

  const addForm = el.querySelector('#add-item-form');
  if (addForm) {
    addForm.onsubmit = async (e) => {
      e.preventDefault();
      const qty = Number(el.querySelector('#ni-qty').value || 0);
      try {
        await addInventoryItem({
          id: el.querySelector('#ni-id').value.trim().toUpperCase(),
          name: el.querySelector('#ni-name').value.trim(),
          zone: el.querySelector('#ni-zone').value,
          vendor: el.querySelector('#ni-vendor').value,
          unit: el.querySelector('#ni-unit').value.trim(),
          baseline_qty: qty,
          on_hand: qty,
          par: Number(el.querySelector('#ni-par').value || 0),
          cadence: 'Monthly',
          salad_bar_bay: el.querySelector('#ni-bay').value || null
        });
        showAddForm = false;
        window.showToast('Added new inventory item!');
        renderInventory(el);
      } catch (err) { window.showToast(err.message, true); }
    };
  }

  el.querySelectorAll('[data-receive]').forEach(b => b.onclick = async () => {
    const item = state.inventory.find(i => i.id === b.dataset.receive);
    const qty = prompt(`Receive delivery for ${item.name} (${item.unit}):`, '1');
    if (!qty || isNaN(qty) || Number(qty) <= 0) return;
    try {
      await logDelivery(item.id, Number(qty));
      window.showToast(`Added +${qty} ${item.unit} to ${item.name}`);
      renderInventory(el);
    } catch (e) { window.showToast(e.message, true); }
  });

  el.querySelectorAll('[data-edit]').forEach(b => b.onclick = async () => {
    const item = state.inventory.find(i => i.id === b.dataset.edit);
    const newBase = prompt(`Set Baseline starting count for ${item.name} (${item.unit}):`, item.baseline_qty);
    if (newBase === null || isNaN(newBase)) return;
    const rawPar = prompt(`Set Manual Par for ${item.name} (leave BLANK to return to Auto-Adaptive):`, ap[item.id]?.isLocked ? item.par : '');
    if (rawPar === null) return;
    const lockPar = rawPar.trim() !== '';
    const parVal = lockPar ? Number(rawPar) : 0;
    if (lockPar && isNaN(parVal)) return;
    try {
      await updateBaseline(item.id, Number(newBase), parVal, lockPar);
      window.showToast(lockPar ? `Locked Manual Par (${parVal}) for ${item.name}` : `Reset ${item.name} to Auto-Adaptive Par`);
      renderInventory(el);
    } catch (e) { window.showToast(e.message, true); }
  });

  el.querySelectorAll('[data-print-po]').forEach(b => b.onclick = () => {
    const vendor = b.dataset.printPo;
    window.printSheet(buildPoPrintHtml(vendor, po.byVendor[vendor] || [], po.upcomingCount));
  });

  el.querySelectorAll('[data-save-po]').forEach(b => b.onclick = async () => {
    const vendor = b.dataset.savePo;
    try {
      await saveDraftPO(vendor, po.byVendor[vendor] || []);
      window.showToast(`Saved Draft PO for ${vendor} to Supabase`);
    } catch (e) { window.showToast(e.message, true); }
  });
}
