import { state, saveTempLog, todayStr } from '../state.js';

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

function isOk(val, rule) {
  if (val === null || val === undefined || val === '') return true;
  const n = Number(val);
  if (rule === 'cold') return n <= 41;
  if (rule === 'freeze') return n <= 0;
  return n >= 135;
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

      <div style="margin-top: 18px; font-size: 10px; color: #475569;">
        Danger Zone: 41°F–135°F · Cold Hold ≤ 41°F · Freezer ≤ 0°F · Hot Hold ≥ 135°F · Cook/Reheat ≥ 165°F.
      </div>
    </div>
  `;
}

let logDate = todayStr();

export function renderTemps(el) {
  const existing = state.temps.find(t => t.log_date === logDate) || {};

  el.innerHTML = `
    <div class="grid lg:grid-cols-3 gap-5">
      <form id="temp-form" class="lg:col-span-2 bg-white border rounded-xl p-4 space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-bold text-base">Daily Temperature Log</h2>
            <p class="text-xs text-slate-500">Pick any today or past date. Out-of-range temps flag automatically.</p>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <input id="temp-date" type="date" value="${logDate}" class="border rounded px-3 py-1.5 text-sm font-semibold" />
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

  el.querySelector('#temp-date').onchange = (e) => { logDate = e.target.value; renderTemps(el); };
  el.querySelectorAll('[data-pick-temp]').forEach(row => row.onclick = () => { logDate = row.dataset.pickTemp; renderTemps(el); });
  el.querySelector('#btn-print-temp').onclick = () => window.printSheet(buildTempPrintHtml(logDate, existing, false));
  el.querySelector('#btn-print-blank-temp').onclick = () => window.printSheet(buildTempPrintHtml(logDate, null, true));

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
    } catch (err) {
      window.showToast(err.message, true);
    }
  };
}
