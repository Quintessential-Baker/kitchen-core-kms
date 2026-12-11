import { state, saveTempLog, saveCleaningLog, todayStr } from '../state.js';

const UNITS = [
  { key: 'walk_in_cooler',  label: 'Walk-In Cooler',                     rule: 'cold',   target: '≤ 41°F' },
  { key: 'walk_in_freezer', label: 'Walk-In Freezer',                    rule: 'freeze', target: '≤ 0°F'  },
  { key: 'kitchen_cooler',  label: 'Kitchen Cooler',                     rule: 'cold',   target: '≤ 41°F' },
  { key: 'kitchen_freezer', label: 'Kitchen Freezer',                    rule: 'freeze', target: '≤ 0°F'  },
  { key: 'steam_table',     label: 'Steam Table Well',                   rule: 'hot',    target: '≥ 135°F'},
  { key: 'salad_bar_bay1',  label: 'Salad Bar — Bay 1 (Veggies/Cheese)', rule: 'cold',   target: '≤ 41°F' },
  { key: 'salad_bar_bay2',  label: 'Salad Bar — Bay 2 (Dairy/Fruit)',    rule: 'cold',   target: '≤ 41°F' },
  { key: 'hot_hold',        label: 'Hot Hold (Optional)',                rule: 'hot',    target: '≥ 135°F'}
];

const CLEANING_TASKS = {
  DAILY: {
    title: 'Daily Closeout Cleaning (Mon / Tue / Wed / Fri)',
    items: [
      { id: 'd1', text: 'Breakdown: Move leftovers to shallow pans for 2-stage rapid cooling' },
      { id: 'd2', text: 'Dishwashing: Wash, rinse, sanitize & air-dry all wares (dish machine / 3-comp sink)' },
      { id: 'd3', text: 'Surfaces: Wash, rinse & sanitize prep tables, serving line, steam table, salad bar bays & dining tables' },
      { id: 'd4', text: 'Floors: Sweep and mop kitchen and dining room floors' },
      { id: 'd5', text: 'Trash: Empty all trash/recycling to dumpster and replace liners' },
      { id: 'd6', text: 'Forecast: Pull frozen items for next service day to thaw in walk-in' }
    ]
  },
  WEEKLY: {
    title: 'Weekly Deep Clean (Fridays)',
    items: [
      { id: 'w1', text: 'Walk-In & Reach-In Audit: Scrub shelves, discard expired items, verify FIFO' },
      { id: 'w2', text: 'Deep Fryer Boil-Out: Drain oil, chemical boil-out, neutralize, refill' },
      { id: 'w3', text: 'Stove & Oven Deep Clean: Soak grates, clear burner ports, degrease oven interior & racks' },
      { id: 'w4', text: 'Steam Table Descale: Apply deliming solution to wells and flush' },
      { id: 'w5', text: 'Floor Deck Scrub & Drains: Degrease under equipment, wash mats, flush floor drains' },
      { id: 'w6', text: 'Exhaust Hoods: Remove metal baffle filters and run through dish machine / degrease' },
      { id: 'w7', text: 'Smallwares & Dry Bins: Inspect tools and organize dry storage bins' }
    ]
  },
  MONTHLY: {
    title: 'Monthly Systems Audit (First / Last Week)',
    items: [
      { id: 'm1', text: 'Thermometer Calibration: Calibrate all probe thermometers in 32°F ice-water bath' },
      { id: 'm2', text: 'Walk-In Deep Scrub: Thoroughly scrub walk-in refrigerator floor and walls' },
      { id: 'm3', text: 'Dry Storage Overhaul: Empty & wipe shelves, check expirations, re-label bulk bins' },
      { id: 'm4', text: 'Heavy Equipment & Descale: Clean behind stoves/fridges; descale dish machine / 3-comp sink' },
      { id: 'm5', text: 'First Aid & SDS: Verify First Aid kit is stocked and all chemical SDS sheets are present' }
    ]
  }
};

function isOk(val, rule) {
  if (val === null || val === undefined || val === '') return true;
  const n = Number(val);
  if (rule === 'cold') return n <= 41;
  if (rule === 'freeze') return n <= 0;
  return n >= 135;
}

function getMondayOf(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getPeriodInfo(cadence, dateStr) {
  if (cadence === 'DAILY') return { key: `DAILY:${dateStr}`, label: dateStr };
  if (cadence === 'WEEKLY') {
    const mon = getMondayOf(dateStr);
    return { key: `WEEKLY:${mon}`, label: `Week of ${mon}` };
  }
  const ym = dateStr.slice(0, 7);
  return { key: `MONTHLY:${ym}`, label: ym };
}

function buildTempPrintHtml(date, data, isBlank = false) {
  return `
    <div style="font-family: system-ui, sans-serif;">
      <div style="border-bottom: 3px solid #b91c1c; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end;">
        <div>
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #b91c1c;">The Salvation Army · Butler, PA · ServSafe / HACCP</div>
          <h1 style="font-size: 18px; font-weight: 800; margin: 2px 0 0;">${isBlank ? 'Blank Daily Temperature Clipboard Sheet' : `Daily Temperature Log — ${date}`}</h1>
        </div>
        <div style="text-align: right; font-size: 11px; color: #475569;">
          <div><strong>Date:</strong> ${isBlank ? '____ / ____ / 20____' : date}</div>
          <div><strong>Logged By:</strong> ${isBlank ? '_____________________' : (data?.logged_by || '—')}</div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width: 42%;">Equipment / Station</th>
            <th style="width: 14%;">Target</th>
            <th style="width: 14%;">Temp (°F)</th>
            <th style="width: 14%;">Status</th>
            <th style="width: 16%;">Initials</th>
          </tr>
        </thead>
        <tbody>
          ${UNITS.map(u => {
            const val = isBlank ? '' : data?.[u.key];
            const hasVal = val !== null && val !== undefined && val !== '';
            const ok = isOk(val, u.rule);
            return `
              <tr>
                <td><strong>${u.label}</strong></td>
                <td>${u.target}</td>
                <td style="font-weight: 700;">${hasVal ? `${val}°F` : ''}</td>
                <td style="font-weight: 700; color: ${!hasVal ? '#475569' : ok ? '#047857' : '#b91c1c'};">
                  ${isBlank ? '☐ PASS  ☐ FIX' : (hasVal ? (ok ? 'PASS' : 'ALERT') : '—')}
                </td>
                <td></td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
      <div style="margin-top: 14px; border: 1px solid #cbd5e1; padding: 10px; min-height: 58px; font-size: 11px;">
        <strong>Corrective Action / Notes:</strong>
        <div style="margin-top: 4px;">${isBlank ? '' : (data?.notes || 'None')}</div>
      </div>
    </div>
  `;
}

function buildCleaningPrintHtml(cadence, periodLabel, savedMap) {
  const cfg = CLEANING_TASKS[cadence];
  return `
    <div style="font-family: system-ui, sans-serif;">
      <div style="border-bottom: 3px solid #b91c1c; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end;">
        <div>
          <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #b91c1c;">The Salvation Army · Butler, PA · Sanitation &amp; Maintenance</div>
          <h1 style="font-size: 18px; font-weight: 800; margin: 2px 0 0;">${cfg.title}</h1>
        </div>
        <div style="text-align: right; font-size: 11px; color: #475569;">
          <div><strong>Period:</strong> ${periodLabel}</div>
          <div><strong>Printed:</strong> ${todayStr()}</div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width: 8%;">Done</th>
            <th style="width: 64%;">Task Description</th>
            <th style="width: 14%;">Initials</th>
            <th style="width: 14%;">Date / Time</th>
          </tr>
        </thead>
        <tbody>
          ${cfg.items.map(t => {
            const rec = savedMap[t.id];
            return `
              <tr>
                <td style="text-align: center; font-size: 14px;">${rec?.done ? '☑' : '☐'}</td>
                <td>${t.text}</td>
                <td>${rec?.done ? (rec.by || 'WC') : ''}</td>
                <td>${rec?.done ? (rec.at || '') : ''}</td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
      <div style="margin-top: 22px; display: flex; justify-content: space-between; font-size: 11px;">
        <div>Manager / Lead Sign-Off: _____________________________</div>
        <div>Date: ____________________</div>
      </div>
    </div>
  `;
}

let logDate = todayStr();
let subTab = 'TEMPS';

export function renderTemps(el) {
  const existing = state.temps.find(t => t.log_date === logDate) || {};

  const navHtml = `
    <div class="flex flex-wrap items-center justify-between gap-2 mb-4 bg-white border rounded-xl p-3">
      <div class="flex flex-wrap gap-1.5">
        ${[
          ['TEMPS', '🌡 Temp Logs'],
          ['DAILY', '🧼 Daily Cleaning'],
          ['WEEKLY', '📅 Weekly (Fri)'],
          ['MONTHLY', '🗓 Monthly Audit']
        ].map(([id, lbl]) => `
          <button data-subtab="${id}" class="px-3 py-1.5 rounded text-xs font-bold ${subTab === id ? 'bg-red-700 text-white' : 'bg-slate-100 hover:bg-slate-200'}">${lbl}</button>
        `).join('')}
      </div>
      <div class="flex items-center gap-2 text-xs">
        <span class="font-semibold text-slate-600">Date:</span>
        <input id="shared-date" type="date" value="${logDate}" class="border rounded px-2.5 py-1 text-xs font-semibold" />
      </div>
    </div>
  `;

  if (subTab === 'TEMPS') {
    el.innerHTML = navHtml + `
      <div class="grid lg:grid-cols-3 gap-5">
        <form id="temp-form" class="lg:col-span-2 bg-white border rounded-xl p-4 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-bold text-base">Daily Temperature Log (${logDate})</h2>
              <p class="text-xs text-slate-500">Out-of-range temps flag automatically.</p>
            </div>
            <div class="flex gap-1.5">
              <button type="button" id="btn-print-temp" class="px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded hover:bg-slate-900">🖨 Print Log</button>
              <button type="button" id="btn-print-blank-temp" class="px-3 py-1.5 text-xs font-semibold bg-slate-100 border rounded hover:bg-slate-200">🖨 Blank Sheet</button>
            </div>
          </div>

          <div class="grid sm:grid-cols-2 gap-3">
            ${UNITS.map(u => `
              <div class="border rounded-lg p-3 bg-slate-50">
                <div class="flex items-center justify-between mb-1">
                  <label class="text-xs font-bold">${u.label}</label>
                  <span class="text-[11px] text-slate-500">${u.target}</span>
                </div>
                <input type="number" step="0.1" data-temp-key="${u.key}" value="${existing[u.key] ?? ''}" placeholder="°F" class="w-full border rounded px-2.5 py-1.5 text-sm bg-white" />
              </div>
            `).join('')}
          </div>

          <div class="grid sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-semibold mb-1">Logged By</label>
              <input id="temp-by" type="text" value="${existing.logged_by || 'William Clark'}" class="w-full border rounded px-3 py-1.5 text-sm" />
            </div>
            <div>
              <label class="block text-xs font-semibold mb-1">Corrective Action / Notes</label>
              <input id="temp-notes" type="text" value="${existing.notes || ''}" placeholder="Optional" class="w-full border rounded px-3 py-1.5 text-sm" />
            </div>
          </div>

          <button type="submit" class="px-5 py-2 bg-red-700 hover:bg-red-800 text-white text-sm font-bold rounded-lg">Save Temperature Log</button>
        </form>

        <section class="bg-white border rounded-xl p-4">
          <h3 class="font-bold text-sm mb-3">Logged Dates (${state.temps.length})</h3>
          <div class="divide-y max-h-[560px] overflow-y-auto text-xs">
            ${state.temps.map(t => {
              const alerts = UNITS.filter(u => !isOk(t[u.key], u.rule));
              return `
                <div class="py-2.5 cursor-pointer hover:bg-slate-50 px-1 rounded" data-pick-temp="${t.log_date}">
                  <div class="flex items-center justify-between">
                    <span class="font-mono font-bold">${t.log_date}</span>
                    <span class="px-2 py-0.5 rounded text-[10px] font-bold ${alerts.length ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}">
                      ${alerts.length ? `${alerts.length} ALERT` : 'PASS'}
                    </span>
                  </div>
                  <div class="text-slate-500 mt-0.5">
                    Cooler: ${t.walk_in_cooler ?? '-'}° · Bay 1: ${t.salad_bar_bay1 ?? '-'}° · Bay 2: ${t.salad_bar_bay2 ?? '-'}°
                  </div>
                </div>
              `;
            }).join('') || '<p class="text-slate-500">No temperature logs saved yet.</p>'}
          </div>
        </section>
      </div>
    `;

    el.querySelector('#btn-print-temp').onclick = () => window.printSheet(buildTempPrintHtml(logDate, existing, false));
    el.querySelector('#btn-print-blank-temp').onclick = () => window.printSheet(buildTempPrintHtml(logDate, null, true));
    el.querySelectorAll('[data-pick-temp]').forEach(row => row.onclick = () => { logDate = row.dataset.pickTemp; renderTemps(el); });

    el.querySelector('#temp-form').onsubmit = async (e) => {
      e.preventDefault();
      const entry = {
        log_date: logDate,
        logged_by: el.querySelector('#temp-by').value.trim(),
        notes: el.querySelector('#temp-notes').value.trim()
      };
      el.querySelectorAll('[data-temp-key]').forEach(inp => {
        entry[inp.dataset.tempKey] = inp.value === '' ? null : Number(inp.value);
      });
      try {
        await saveTempLog(entry);
        window.showToast(`Saved temp log for ${logDate}`);
        renderTemps(el);
      } catch (err) { window.showToast(err.message, true); }
    };
  } else {
    const cfg = CLEANING_TASKS[subTab];
    const period = getPeriodInfo(subTab, logDate);
    const savedRow = state.cleaning.find(c => c.period_key === period.key);
    const savedMap = savedRow?.tasks || {};
    const doneCount = cfg.items.filter(t => savedMap[t.id]?.done).length;

    el.innerHTML = navHtml + `
      <section class="bg-white border rounded-xl p-4 max-w-4xl mx-auto space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-bold text-base">${cfg.title}</h2>
            <p class="text-xs text-slate-500">Period: <strong>${period.label}</strong> · Completed: <strong>${doneCount} / ${cfg.items.length}</strong></p>
          </div>
          <div class="flex items-center gap-2">
            <input id="clean-initials" value="WC" placeholder="Initials" class="w-16 border rounded px-2 py-1 text-xs font-semibold text-center" />
            <button id="btn-print-clean" class="px-3 py-1.5 text-xs font-semibold bg-slate-800 text-white rounded hover:bg-slate-900">🖨 Print Checklist</button>
          </div>
        </div>

        <div class="divide-y border rounded-lg">
          ${cfg.items.map(item => {
            const rec = savedMap[item.id];
            const checked = Boolean(rec?.done);
            return `
              <label class="flex items-start justify-between gap-3 p-3 cursor-pointer hover:bg-slate-50 ${checked ? 'bg-emerald-50/50' : ''}">
                <div class="flex items-start gap-2.5">
                  <input type="checkbox" data-clean-id="${item.id}" ${checked ? 'checked' : ''} class="mt-0.5 h-4 w-4 rounded" />
                  <span class="text-xs sm:text-sm ${checked ? 'line-through text-slate-500' : 'font-medium text-slate-900'}">${item.text}</span>
                </div>
                <span class="text-[11px] text-slate-500 whitespace-nowrap">${checked ? `${rec.by || 'WC'} · ${rec.at || ''}` : 'Pending'}</span>
              </label>
            `;
          }).join('')}
        </div>
      </section>
    `;

    el.querySelector('#btn-print-clean').onclick = () => window.printSheet(buildCleaningPrintHtml(subTab, period.label, savedMap));

    el.querySelectorAll('[data-clean-id]').forEach(chk => {
      chk.onchange = async () => {
        const id = chk.dataset.cleanId;
        const initials = el.querySelector('#clean-initials').value.trim() || 'WC';
        const nextMap = { ...savedMap };
        if (chk.checked) {
          const stamp = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
          nextMap[id] = { done: true, by: initials, at: `${todayStr().slice(5)} ${stamp}` };
        } else {
          delete nextMap[id];
        }
        try {
          await saveCleaningLog(period.key, subTab, nextMap);
          renderTemps(el);
        } catch (err) { window.showToast(err.message, true); }
      };
    });
  }

  el.querySelectorAll('[data-subtab]').forEach(b => b.onclick = () => { subTab = b.dataset.subtab; renderTemps(el); });
  el.querySelector('#shared-date').onchange = (e) => { logDate = e.target.value; renderTemps(el); };
}
