import { state, computePoSuggestions, logDelivery, updateBaseline, updateItemZone, saveDraftPO, dispatchVendorOrderEmail, addInventoryItem, saveBlindAudit, r2, todayStr } from '../state.js';
import { isNativeApp, scanBarcodeNative } from '../native.js';

const ZONES = [
  'Walk-In Cooler',
  'Walk-In Freezer',
  'Stockroom',
  'Kitchen Cooler',
  'Kitchen Freezer',
  'Kitchen Dry Goods'
];

let subTab = 'STOCK';
let activeFilter = 'ALL';
let searchTerm = '';
let showAddForm = false;
let auditZone = 'Walk-In Cooler';
let auditDraft = {};
let auditReview = null;

const DEFAULT_ORDER_EMAILS = 'amy.tebay@use.salvationarmy.org, darlene.means@use.salvationarmy.org';

function buildOrderEmail(vendor, lines, upcomingCount) {
  const subject = `Kitchen Order Request — ${vendor} (${todayStr()})`;
  const body = [
    'Hi Amy & Major Darlene,',
    '',
    `Here is the Kitchen Order Request for ${vendor} covering ${upcomingCount} upcoming service day(s) at The Salvation Army Butler (313 W. Cunningham St.):`,
    '',
    ...lines.map(l => `- [${l.id}] ${l.name} — Order ${l.orderQty} ${l.unit} (On hand: ${l.on_hand} | Adaptive Par: ${l.par} | ${l.reason})`),
    '',
    `Total Items Requested: ${lines.length}`,
    '',
    'Please let me know if any adjustments are needed before placing the order.',
    '',
    'Thank you,',
    'Salvation Army Butler — Kitchen Core KMS'
  ].join('\n');
  return { subject, body };
}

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

function buildBlankAuditPrintHtml(zone, items) {
  const rows = [];
  const totalLines = Math.max(30, items.length);
  for (let i = 0; i < totalLines; i++) {
    const it = items[i];
    rows.push(`
      <tr>
        <td style="width: 6%; text-align: center; color: #64748b;">${i + 1}</td>
        <td style="width: 14%; font-family: monospace;">${it ? it.id : ''}</td>
        <td style="width: 40%;"><strong>${it ? it.name : ''}</strong></td>
        <td style="width: 14%;">${it ? it.unit : ''}</td>
        <td style="width: 14%;"></td>
        <td style="width: 12%;"></td>
      </tr>
    `);
  }
  return `
    <div style="font-family: system-ui, sans-serif;">
      <div style="border-bottom: 3px solid #b91c1c; padding-bottom: 6px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: flex-end;">
        <div>
          <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; color: #b91c1c;">The Salvation Army · Butler, PA · Weekly Physical Inventory</div>
          <h1 style="font-size: 16px; font-weight: 800; margin: 2px 0 0;">Blind Physical Count Sheet — ${zone}</h1>
        </div>
        <div style="text-align: right; font-size: 10px; color: #475569;">
          <div><strong>Date:</strong> ____ / ____ / 20____</div>
          <div><strong>Counted By:</strong> _____________________</div>
        </div>
      </div>
      <p style="font-size: 10px; color: #475569; margin: 0 0 8px;">Count actual physical stock on shelves without referencing system totals. Record partial units as decimals (.25, .5, .75).</p>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>SKU</th>
            <th>Item Description</th>
            <th>Unit</th>
            <th>Actual Count</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>${rows.join('')}</tbody>
      </table>
      <div style="margin-top: 14px; display: flex; justify-content: space-between; font-size: 10px;">
        <div>Auditor Signature: _____________________________</div>
        <div>Manager Verification: _____________________________</div>
      </div>
    </div>
  `;
}

export function renderInventory(el) {
  const po = computePoSuggestions();
  const ap = po.adaptiveByItem;

  const topToggle = `
    <div class="flex flex-wrap items-center justify-between gap-2 mb-4 bg-white border border-slate-200/80 rounded-xl p-3 shadow-sm">
      <div class="flex flex-wrap gap-1.5">
        <button data-inv-sub="STOCK" class="px-3 py-1.5 rounded-lg text-xs font-bold transition ${subTab === 'STOCK' ? 'bg-red-700 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">📦 Living Stock &amp; Adaptive POs</button>
        <button data-inv-sub="AUDIT" class="px-3 py-1.5 rounded-lg text-xs font-bold transition ${subTab === 'AUDIT' ? 'bg-red-700 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">📋 Blind Physical Audit</button>
      </div>
      <span class="text-xs text-slate-500">${state.inventory.length} items across 6 storage zones</span>
    </div>
  `;

  if (subTab === 'AUDIT') {
    const zoneItems = state.inventory.filter(i => i.zone === auditZone);
    const recentAudits = state.transactions.filter(t => t.tx_type === 'AUDIT_ADJ').slice(0, 20);

    el.innerHTML = topToggle + `
      <div class="grid lg:grid-cols-3 gap-5">
        <section class="lg:col-span-2 bg-white border border-slate-200/80 rounded-xl p-4 shadow-sm space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-bold text-base">Blind Physical Count — ${auditZone}</h2>
              <p class="text-xs text-slate-500">System on-hand numbers stay hidden for an unbiased count. Leave uncounted items blank.</p>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <select id="audit-zone-sel" class="border rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white">
                ${ZONES.map(z => `<option value="${z}" ${z === auditZone ? 'selected' : ''}>${z}</option>`).join('')}
              </select>
              <button id="btn-print-blind" class="px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded-lg hover:bg-slate-900">🖨 Print Blank 30-Line Sheet</button>
            </div>
          </div>

          ${auditReview ? `
            <div class="border border-amber-300 bg-amber-50 rounded-xl p-3.5 space-y-2.5">
              <div class="flex items-center justify-between">
                <h3 class="font-bold text-sm text-amber-950">Variance Review (${auditReview.changes.length} adjustments found)</h3>
                <button id="btn-cancel-review" class="text-xs font-semibold text-slate-600 underline">Back to Edit</button>
              </div>
              ${auditReview.changes.length ? `
                <div class="divide-y divide-amber-200 text-xs max-h-60 overflow-y-auto">
                  ${auditReview.changes.map(c => `
                    <div class="py-1.5 flex items-center justify-between gap-2">
                      <div><strong>${c.name}</strong> <span class="text-slate-600">(System: ${c.expected} → Counted: ${c.actual} ${c.unit})</span></div>
                      <span class="font-bold ${c.delta < 0 ? 'text-red-700' : 'text-emerald-700'}">${c.delta > 0 ? '+' : ''}${c.delta} ${c.unit}</span>
                    </div>
                  `).join('')}
                </div>
                <button id="btn-commit-audit" class="px-4 py-2 bg-red-700 hover:bg-red-800 text-white text-xs font-bold rounded-lg shadow-sm">✓ Reconcile &amp; Update Cloud Stock</button>
              ` : '<p class="text-xs text-emerald-800 font-semibold">100% Match! All entered counts match system stock with zero variance.</p>'}
            </div>
          ` : ''}

          <form id="blind-audit-form" class="space-y-3">
            <div class="overflow-x-auto border rounded-lg">
              <table class="w-full text-xs text-left">
                <thead class="bg-slate-100 text-slate-600 uppercase">
                  <tr>
                    <th class="p-2">SKU</th>
                    <th class="p-2">Item</th>
                    <th class="p-2">Unit</th>
                    <th class="p-2 text-right">Physical Count (Blind)</th>
                  </tr>
                </thead>
                <tbody class="divide-y">
                  ${zoneItems.map(it => `
                    <tr class="hover:bg-slate-50">
                      <td class="p-2 font-mono text-slate-500">${it.id}</td>
                      <td class="p-2 font-semibold">${it.name}</td>
                      <td class="p-2 text-slate-500">${it.unit}</td>
                      <td class="p-2 text-right">
                        <input type="number" step="0.25" min="0" data-audit-id="${it.id}" value="${auditDraft[it.id] ?? ''}" placeholder="—" class="w-24 border rounded-lg px-2 py-1 text-xs text-right bg-white font-semibold" />
                      </td>
                    </tr>
                  `).join('') || '<tr><td colspan="4" class="p-4 text-center text-slate-500">No items assigned to this zone yet.</td></tr>'}
                </tbody>
              </table>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div class="flex items-center gap-2 text-xs">
                <span class="font-semibold text-slate-600">Auditor Initials:</span>
                <input id="audit-by" value="WC" class="w-16 border rounded-lg px-2 py-1.5 text-xs font-bold text-center" />
              </div>
              <div class="flex gap-2">
                <button type="button" id="btn-clear-audit" class="px-3 py-2 text-xs font-semibold border rounded-lg hover:bg-slate-50">Clear Inputs</button>
                <button type="submit" class="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg shadow-sm">Check Variance &amp; Reconcile →</button>
              </div>
            </div>
          </form>
        </section>

        <section class="bg-white border border-slate-200/80 rounded-xl p-4 shadow-sm">
          <h3 class="font-bold text-sm mb-2">Recent Audit Variances (${recentAudits.length})</h3>
          <p class="text-[11px] text-slate-500 mb-3">Every reconciled count logs an AUDIT_ADJ variance entry to keep POs free of ghost inventory.</p>
          <div class="divide-y max-h-[520px] overflow-y-auto text-xs">
            ${recentAudits.map(a => {
              const inv = state.inventory.find(i => i.id === a.item_id);
              const pos = Number(a.qty) >= 0;
              return `
                <div class="py-2 flex justify-between gap-2">
                  <div>
                    <div class="font-semibold">${inv ? inv.name : a.item_id}</div>
                    <div class="text-[11px] text-slate-500">${a.service_date} · ${a.note || 'Audit adjustment'}</div>
                  </div>
                  <span class="font-bold whitespace-nowrap ${pos ? 'text-emerald-700' : 'text-red-700'}">${pos ? '+' : ''}${a.qty}</span>
                </div>
              `;
            }).join('') || '<p class="text-slate-500">No blind audit adjustments recorded yet.</p>'}
          </div>
        </section>
      </div>
    `;

    el.querySelectorAll('[data-inv-sub]').forEach(b => b.onclick = () => { subTab = b.dataset.invSub; renderInventory(el); });
    el.querySelector('#audit-zone-sel').onchange = (e) => { auditZone = e.target.value; auditReview = null; renderInventory(el); };
    el.querySelector('#btn-print-blind').onclick = () => window.printSheet(buildBlankAuditPrintHtml(auditZone, zoneItems));
    el.querySelectorAll('[data-audit-id]').forEach(inp => {
      inp.oninput = () => { auditDraft[inp.dataset.auditId] = inp.value; };
    });
    el.querySelector('#btn-clear-audit').onclick = () => { auditDraft = {}; auditReview = null; renderInventory(el); };

    const cancelRev = el.querySelector('#btn-cancel-review');
    if (cancelRev) cancelRev.onclick = () => { auditReview = null; renderInventory(el); };

    const commitBtn = el.querySelector('#btn-commit-audit');
    if (commitBtn) {
      commitBtn.onclick = async () => {
        try {
          const count = await saveBlindAudit(auditReview.entries, auditReview.auditor);
          auditDraft = {};
          auditReview = null;
          window.showToast(`Reconciled ${count} item(s) — Living Stock & POs updated!`);
          renderInventory(el);
        } catch (err) { window.showToast(err.message, true); }
      };
    }

    el.querySelector('#blind-audit-form').onsubmit = (e) => {
      e.preventDefault();
      const entries = [];
      const changes = [];
      el.querySelectorAll('[data-audit-id]').forEach(inp => {
        if (inp.value === '' || isNaN(inp.value)) return;
        const actual = r2(inp.value);
        const item = state.inventory.find(i => i.id === inp.dataset.auditId);
        if (!item) return;
        entries.push({ item_id: item.id, actual });
        const delta = r2(actual - r2(item.on_hand));
        if (Math.abs(delta) >= 0.01) {
          changes.push({ name: item.name, expected: r2(item.on_hand), actual, delta, unit: item.unit });
        }
      });
      if (!entries.length) {
        window.showToast('Enter at least one physical count first.', true);
        return;
      }
      auditReview = { entries, changes, auditor: el.querySelector('#audit-by').value.trim() || 'WC' };
      renderInventory(el);
    };
    return;
  }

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

  el.innerHTML = topToggle + `
    <div class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
      <div class="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-sm">
        <div class="text-xs font-medium text-slate-500">Total Tracked Items</div>
        <div class="text-2xl font-extrabold text-slate-900 mt-0.5">${state.inventory.length}</div>
      </div>
      <div class="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-sm">
        <div class="text-xs font-medium text-slate-500">Needs Restock (&lt; Adaptive Par)</div>
        <div class="text-2xl font-extrabold text-amber-600 mt-0.5">${lowCount}</div>
      </div>
      <div class="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-sm">
        <div class="text-xs font-medium text-slate-500">Out of Stock</div>
        <div class="text-2xl font-extrabold text-red-600 mt-0.5">${outCount}</div>
      </div>
      <div class="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-sm">
        <div class="text-xs font-medium text-slate-500">Upcoming Planned Days</div>
        <div class="text-2xl font-extrabold text-slate-800 mt-0.5">${po.upcomingCount}</div>
      </div>
    </div>

    <section class="bg-white border border-slate-200/80 rounded-xl p-4 mb-5 shadow-sm">
      <div class="mb-3">
        <h2 class="font-bold text-base">Learning Adaptive PO Suggestions</h2>
        <p class="text-xs text-slate-500">Only suggests items needed for upcoming Planned Menus, verified 30-day usage burn, or locked Manual Pars (unused items auto-zero).</p>
      </div>
      <div class="grid ${Object.keys(po.byVendor).length > 1 ? 'md:grid-cols-2' : 'grid-cols-1'} gap-4">
        ${Object.entries(po.byVendor).map(([vendor, lines]) => `
          <div class="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <h3 class="font-bold text-sm text-slate-900">${vendor} <span class="text-slate-500 font-normal">(${lines.length} items)</span></h3>
              <div class="flex gap-1.5">
                <button data-email-po="${vendor}" class="px-2.5 py-1 text-xs font-semibold bg-blue-700 text-white rounded-lg hover:bg-blue-800">✉ Email Order</button>
                <button data-print-po="${vendor}" class="px-2.5 py-1 text-xs font-semibold bg-slate-800 text-white rounded-lg hover:bg-slate-900">🖨 Print PO</button>
                <button data-save-po="${vendor}" class="px-2.5 py-1 text-xs font-semibold bg-red-700 text-white rounded-lg hover:bg-red-800">Save Draft PO</button>
              </div>
            </div>
            <div class="max-h-56 overflow-y-auto divide-y divide-slate-200/80 text-xs">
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
        `).join('') || '<p class="text-sm text-emerald-700 font-medium">All active and planned items are covered—no orders needed right now.</p>'}
      </div>
    </section>

    <section class="bg-white border border-slate-200/80 rounded-xl p-4 shadow-sm">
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
            <button data-filter="${val}" class="px-2.5 py-1 rounded-lg text-xs font-semibold transition ${activeFilter === val ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">${label}</button>
          `).join('')}
        </div>
        <div class="flex items-center gap-2">
          <input id="inv-search" type="search" value="${searchTerm}" placeholder="Search item, SKU, zone…" class="border rounded-lg px-3 py-1.5 text-xs w-44" />
          ${isNativeApp() ? `<button id="btn-scan-sku" title="Scan a barcode or SKU label" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 text-white hover:bg-slate-900">📷 Scan</button>` : ''}
          <button id="btn-toggle-add-item" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-700 text-white hover:bg-red-800">${showAddForm ? 'Close' : '+ New Item'}</button>
        </div>
      </div>

      ${showAddForm ? `
        <form id="add-item-form" class="border border-slate-200 rounded-xl p-3.5 mb-4 bg-slate-50 grid sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">SKU / ID</label>
            <input id="ni-id" required placeholder="e.g., KC-101" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" />
          </div>
          <div class="sm:col-span-2">
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">Item Name</label>
            <input id="ni-name" required placeholder="e.g., Diced Tomatoes" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" />
          </div>
          <div>
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">Unit</label>
            <input id="ni-unit" required placeholder="cases, cans, bags" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" />
          </div>
          <div>
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">Storage Zone</label>
            <select id="ni-zone" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white">
              ${ZONES.map(z => `<option value="${z}">${z}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">Vendor</label>
            <select id="ni-vendor" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white">
              <option value="Jordan Banana">Jordan Banana</option>
              <option value="Marburger Dairy">Marburger Dairy</option>
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">Starting On Hand</label>
            <input id="ni-qty" type="number" step="0.25" min="0" value="0" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" />
          </div>
          <div>
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">Manual Par (0 = Auto)</label>
            <input id="ni-par" type="number" step="0.25" min="0" value="0" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white" />
          </div>
          <div class="sm:col-span-2">
            <label class="block text-[11px] font-semibold text-slate-600 mb-1">Salad Bar Station (Optional)</label>
            <select id="ni-bay" class="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white">
              <option value="">Not a Salad Bar item</option>
              <option value="Bay 1">Salad Bar: Bay 1</option>
              <option value="Bay 2">Salad Bar: Bay 2</option>
              <option value="Dressings">Salad Bar: Dressings</option>
            </select>
          </div>
          <div class="sm:col-span-2 flex items-end">
            <button type="submit" class="w-full py-2 bg-slate-900 text-white font-bold rounded-lg hover:bg-slate-800 shadow-sm">Save New Inventory Item</button>
          </div>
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
                    <div class="font-semibold text-slate-900">${item.name}</div>
                    <div class="text-[11px] text-slate-500">${item.id} · ${item.vendor}</div>
                  </td>
                  <td class="p-2">
                    <select data-move-zone="${item.id}" class="w-36 border border-slate-300 rounded-md px-1.5 py-1 text-[11px] bg-white">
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
                    <button data-receive="${item.id}" class="px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100">+ Receive</button>
                    <button data-edit="${item.id}" class="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200">Edit Base/Par</button>
                  </td>
                </tr>
              `;
            }).join('') || '<tr><td colspan="6" class="p-4 text-center text-slate-500">No items in this zone yet. Use <strong>+ New Item</strong> or move an item here with the zone dropdown.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>
  `;

  el.querySelectorAll('[data-inv-sub]').forEach(b => b.onclick = () => { subTab = b.dataset.invSub; renderInventory(el); });
  el.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { activeFilter = b.dataset.filter; renderInventory(el); });
  el.querySelector('#inv-search').oninput = (e) => {
    searchTerm = e.target.value;
    const pos = e.target.selectionStart ?? searchTerm.length;
    renderInventory(el);
    const next = el.querySelector('#inv-search');
    if (next) {
      next.focus();
      try { next.setSelectionRange(pos, pos); } catch (_) {}
    }
  };
  const scanBtn = el.querySelector('#btn-scan-sku');
  if (scanBtn) scanBtn.onclick = async () => {
    try {
      // Barcodes can hold any text: keep only characters a SKU uses before it goes into the page.
      const code = (await scanBarcodeNative() || '').replace(/[^\w .\-\/#]/g, '').trim().slice(0, 64);
      if (!code) return;
      const hit = state.inventory.find(i => String(i.id).toLowerCase() === code.toLowerCase());
      searchTerm = hit ? String(hit.id) : code;
      activeFilter = 'ALL';
      renderInventory(el);
      window.showToast(hit ? `Found ${hit.name}` : `No item with SKU ${code}. Showing search results.`, !hit);
    } catch (err) {
      window.showToast(err.message || 'Scan failed', true);
    }
  };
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

  el.querySelectorAll('[data-email-po]').forEach(b => b.onclick = async () => {
    const vendor = b.dataset.emailPo;
    const lines = po.byVendor[vendor] || [];
    await dispatchVendorOrderEmail(vendor, lines, po.upcomingCount);
    window.showToast(`Opened ${vendor} order email & marked SENT for this week`);
    window.render();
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
