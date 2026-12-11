export let sb = null;

export const state = {
  connected: false,
  inventory: [],
  recipes: [],
  menu: [],
  transactions: [],
  temps: [],
  pos: [],
  tags: [],
  cleaning: [],
  settings: {}
};

export const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getLockedPars() {
  try { return JSON.parse(localStorage.getItem('core_locked_pars') || '{}'); } catch (_) { return {}; }
}

export function setLockedPar(itemId, locked) {
  const map = getLockedPars();
  if (locked) map[itemId] = true;
  else delete map[itemId];
  localStorage.setItem('core_locked_pars', JSON.stringify(map));
}

export function initSupabase() {
  const url = localStorage.getItem('core_sb_url');
  const key = localStorage.getItem('core_sb_key');
  if (!url || !key || !window.supabase) {
    state.connected = false;
    return false;
  }
  sb = window.supabase.createClient(url, key);
  state.connected = true;
  return true;
}

export async function loadAll() {
  if (!sb) throw new Error('Supabase not configured');
  const [inv, rec, men, tx, tmp, po, tag, cln, cfg] = await Promise.all([
    sb.from('core_inventory').select('*').order('zone').order('name'),
    sb.from('core_recipes').select('*').order('name'),
    sb.from('core_menu_plan').select('*').order('service_date'),
    sb.from('core_transactions').select('*').order('service_date', { ascending: false }),
    sb.from('core_temp_logs').select('*').order('log_date', { ascending: false }),
    sb.from('core_purchase_orders').select('*').order('created_at', { ascending: false }),
    sb.from('core_storage_tags').select('*').order('use_by_date', { ascending: true }),
    sb.from('core_cleaning_logs').select('*'),
    sb.from('core_settings').select('*')
  ]);
  for (const res of [inv, rec, men, tx, tmp, po, tag, cln, cfg]) {
    if (res.error) throw res.error;
  }
  state.inventory = inv.data || [];
  state.recipes = rec.data || [];
  state.menu = men.data || [];
  state.transactions = tx.data || [];
  state.temps = tmp.data || [];
  state.pos = po.data || [];
  state.tags = tag.data || [];
  state.cleaning = cln.data || [];
  state.settings = {};
  for (const row of cfg.data || []) state.settings[row.key] = row.value;
  if (state.settings.order_emails) localStorage.setItem('core_order_emails', state.settings.order_emails);
  if (state.settings.locked_pars) localStorage.setItem('core_locked_pars', JSON.stringify(state.settings.locked_pars));
  recalcOnHandLocal();
}

export function recalcOnHandLocal() {
  const deltaByItem = {};
  for (const tx of state.transactions) {
    deltaByItem[tx.item_id] = (deltaByItem[tx.item_id] || 0) + Number(tx.qty || 0);
  }
  for (const item of state.inventory) {
    item.on_hand = Math.max(0, r2(Number(item.baseline_qty || 0) + (deltaByItem[item.id] || 0)));
  }
}

export async function syncInventoryOnHand(itemIds = null) {
  recalcOnHandLocal();
  const targets = itemIds ? state.inventory.filter(i => itemIds.includes(i.id)) : state.inventory;
  await Promise.all(
    targets.map(item => sb.from('core_inventory').update({ on_hand: item.on_hand }).eq('id', item.id))
  );
}

export async function saveEodEntry({ service_date, cooked_portions, served_portions, eod_notes, txRows, leftoverTag, beverageTags = [], saladPanUpdates = [] }) {
  const leftovers = Math.max(0, Number(cooked_portions || 0) - Number(served_portions || 0));
  const prevAffected = state.transactions
    .filter(t => t.service_date === service_date && ['EOD_USE', 'SALAD_BAR_USE', 'WASTE'].includes(t.tx_type))
    .map(t => t.item_id);

  const { error: delErr } = await sb
    .from('core_transactions')
    .delete()
    .eq('service_date', service_date)
    .in('tx_type', ['EOD_USE', 'SALAD_BAR_USE', 'WASTE']);
  if (delErr) throw delErr;

  const cleanRows = txRows
    .filter(r => Number(r.qty) > 0)
    .map(r => ({
      service_date,
      item_id: r.item_id,
      tx_type: r.tx_type,
      qty: -Math.abs(r2(r.qty)),
      note: r.note || ''
    }));

  if (cleanRows.length) {
    const { error: insErr } = await sb.from('core_transactions').insert(cleanRows);
    if (insErr) throw insErr;
  }

  const { error: menuErr } = await sb
    .from('core_menu_plan')
    .update({
      status: 'SERVED',
      cooked_portions: Number(cooked_portions || 0),
      served_portions: Number(served_portions || 0),
      leftovers_saved: leftovers,
      eod_notes: eod_notes || ''
    })
    .eq('service_date', service_date);
  if (menuErr) throw menuErr;

  if (leftoverTag) {
    const { error: tagErr } = await sb.from('core_storage_tags').insert(leftoverTag);
    if (tagErr) throw tagErr;
  }

  if (Array.isArray(beverageTags) && beverageTags.length) {
    for (const bt of beverageTags) {
      const existing = state.tags.find(
        t => t.status === 'ACTIVE' && t.category === 'Beverage Carton' && t.item_name === bt.item_name
      );
      if (existing) {
        if (existing.use_by_date !== bt.use_by_date || existing.qty_label !== bt.qty_label) {
          const { error: upErr } = await sb
            .from('core_storage_tags')
            .update({ use_by_date: bt.use_by_date, prep_date: service_date, qty_label: bt.qty_label })
            .eq('id', existing.id);
          if (upErr) throw upErr;
        }
      } else {
        const { error: insTagErr } = await sb.from('core_storage_tags').insert(bt);
        if (insTagErr) throw insTagErr;
      }
    }
  }

  if (Array.isArray(saladPanUpdates) && saladPanUpdates.length) {
    const history = structuredClone(state.settings?.salad_bar_pan_history || {});
    if (!history[service_date]) history[service_date] = {};

    for (const upd of saladPanUpdates) {
      history[service_date][upd.item_id] = {
        prevLeft: upd.prevLeft,
        opened: upd.opened,
        endLeft: upd.endLeft,
        discarded: upd.discarded,
        consumed: upd.consumed,
        patrons: upd.patrons
      };

      const existing = state.tags.find(
        t => t.status === 'ACTIVE' && t.category === 'Salad Bar Pan' && t.item_name === upd.item_name
      );

      if (upd.discarded > 0 && upd.endLeft <= 0) {
        if (existing) {
          const { error: dErr } = await sb
            .from('core_storage_tags')
            .update({
              status: 'DISCARDED',
              qty_label: `0 (Discarded ${upd.discarded} ${upd.unit})`,
              notes: `Discarded at EOD ${service_date}`
            })
            .eq('id', existing.id);
          if (dErr) throw dErr;
        } else {
          const { error: insErr } = await sb.from('core_storage_tags').insert({
            item_name: upd.item_name,
            qty_label: `0 (Discarded ${upd.discarded} ${upd.unit})`,
            category: 'Salad Bar Pan',
            zone: upd.zone,
            prep_date: service_date,
            use_by_date: service_date,
            status: 'DISCARDED',
            initials: 'WC',
            notes: `Discarded at EOD ${service_date}`
          });
          if (insErr) throw insErr;
        }
      } else if (upd.endLeft > 0) {
        if (existing) {
          const patch = { qty_label: `${upd.endLeft} ${upd.unit}` };
          if (upd.opened > 0) {
            patch.prep_date = service_date;
            patch.use_by_date = upd.use_by_date;
          }
          const { error: uErr } = await sb.from('core_storage_tags').update(patch).eq('id', existing.id);
          if (uErr) throw uErr;
        } else {
          const { error: insErr } = await sb.from('core_storage_tags').insert({
            item_name: upd.item_name,
            qty_label: `${upd.endLeft} ${upd.unit}`,
            category: 'Salad Bar Pan',
            zone: upd.zone,
            prep_date: service_date,
            use_by_date: upd.use_by_date,
            status: 'ACTIVE',
            initials: 'WC',
            notes: 'Carried over via EOD Salad Bar'
          });
          if (insErr) throw insErr;
        }
      } else if (existing) {
        const { error: fErr } = await sb
          .from('core_storage_tags')
          .update({ status: 'USED', qty_label: `0 ${upd.unit}`, notes: `Finished at EOD ${service_date}` })
          .eq('id', existing.id);
        if (fErr) throw fErr;
      }
    }

    await saveSetting('salad_bar_pan_history', history);
  }

  await loadAll();
  const affectedIds = [...new Set([...prevAffected, ...cleanRows.map(r => r.item_id)])];
  await syncInventoryOnHand(affectedIds);
}

export async function logDelivery(item_id, qty, note = 'Delivery received') {
  const { error } = await sb.from('core_transactions').insert({
    service_date: todayStr(),
    item_id,
    tx_type: 'RECEIVE',
    qty: Math.abs(r2(qty)),
    note
  });
  if (error) throw error;
  await loadAll();
  await syncInventoryOnHand([item_id]);
}

export async function logWasteItem({ service_date, item_id, qty, reason, note }) {
  const { error } = await sb.from('core_transactions').insert({
    service_date: service_date || todayStr(),
    item_id,
    tx_type: 'WASTE',
    qty: -Math.abs(r2(qty)),
    note: note ? `${reason} — ${note}` : reason
  });
  if (error) throw error;
  await loadAll();
  await syncInventoryOnHand([item_id]);
}

export async function addStorageTag(tag) {
  const { error } = await sb.from('core_storage_tags').insert(tag);
  if (error) throw error;
  await loadAll();
}

export async function setTagStatus(id, status) {
  const { error } = await sb.from('core_storage_tags').update({ status }).eq('id', id);
  if (error) throw error;
  await loadAll();
}

export async function updateBaseline(item_id, baseline_qty, par, lockPar = true) {
  const { error } = await sb
    .from('core_inventory')
    .update({ baseline_qty: r2(baseline_qty), par: r2(par) })
    .eq('id', item_id);
  if (error) throw error;
  setLockedPar(item_id, lockPar);
  await saveSetting("locked_pars", getLockedPars());
  await loadAll();
  await syncInventoryOnHand([item_id]);
}

export async function saveTempLog(entry) {
  const { error } = await sb.from('core_temp_logs').upsert(entry, { onConflict: 'log_date' });
  if (error) throw error;
  await loadAll();
}

export async function saveCleaningLog(period_key, cadence, tasks) {
  const { error } = await sb
    .from('core_cleaning_logs')
    .upsert({ period_key, cadence, tasks, updated_at: new Date().toISOString() }, { onConflict: 'period_key' });
  if (error) throw error;
  await loadAll();
}

export async function saveDraftPO(vendor, lines) {
  const { error } = await sb.from('core_purchase_orders').insert({ vendor, status: 'DRAFT', lines });
  if (error) throw error;
  await loadAll();
}

export async function addInventoryItem(item) {
  const { error } = await sb.from('core_inventory').insert(item);
  if (error) throw error;
  await loadAll();
}

export async function addMenuDate(entry) {
  const { error } = await sb.from('core_menu_plan').upsert(entry, { onConflict: 'service_date' });
  if (error) throw error;
  await loadAll();
}

export function getItem30DayUsage(itemId) {
  const cutoff = addDays(todayStr(), -30);
  let totalUsed = 0;
  for (const t of state.transactions) {
    if (t.item_id !== itemId) continue;
    if (!['EOD_USE', 'SALAD_BAR_USE', 'WASTE'].includes(t.tx_type)) continue;
    if (String(t.service_date || '') < cutoff) continue;
    totalUsed += Math.abs(Number(t.qty || 0));
  }
  return r2(totalUsed);
}

export function computePoSuggestions() {
  const upcomingDays = state.menu.filter(m => m.status === 'PLANNED');
  const bomDemand = {};
  for (const day of upcomingDays) {
    if (!day.recipe_id) continue;
    const rec = state.recipes.find(r => r.id === day.recipe_id);
    if (!rec) continue;
    const scale = Number(day.planned_portions || 40) / Number(rec.base_servings || 40);
    for (const ing of rec.ingredients || []) {
      bomDemand[ing.item_id] = (bomDemand[ing.item_id] || 0) + Number(ing.qty || 0) * scale;
    }
  }

  const lockedMap = getLockedPars();
  const byVendor = {};
  const adaptiveByItem = {};
  const horizonDays = Math.max(7, upcomingDays.length * 2);

  for (const item of state.inventory) {
    const menuNeed = r2(bomDemand[item.id] || 0);
    const used30d = getItem30DayUsage(item.id);
    const isPerishable = Boolean(item.salad_bar_bay) || /cooler|milk|dairy|produce/i.test(`${item.zone} ${item.vendor}`);
    const burnDays = isPerishable ? 7 : Math.min(30, horizonDays);
    const burnNeed = r2((used30d / 30) * burnDays);
    const isLocked = Boolean(lockedMap[item.id]);

    let adaptivePar = 0;
    let reason = 'Unused';
    if (isLocked) {
      adaptivePar = r2(Math.max(menuNeed, Number(item.par || 0)));
      reason = 'Manual Par';
    } else if (menuNeed > 0 || burnNeed > 0) {
      adaptivePar = r2(Math.max(menuNeed, burnNeed) * 1.1);
      reason = menuNeed > 0 && burnNeed > 0 ? 'Menu + Usage' : (menuNeed > 0 ? 'Planned Menu' : '30d Usage Burn');
    }

    adaptiveByItem[item.id] = { adaptivePar, menuNeed, burnNeed, used30d, isLocked, reason };

    if (adaptivePar <= 0) continue;
    const shortfall = r2(adaptivePar - Number(item.on_hand || 0));
    if (shortfall > 0.05) {
      const orderQty = Math.ceil(shortfall);
      if (!byVendor[item.vendor]) byVendor[item.vendor] = [];
      byVendor[item.vendor].push({
        id: item.id,
        name: item.name,
        unit: item.unit,
        on_hand: item.on_hand,
        par: adaptivePar,
        plannedNeed: menuNeed,
        burnNeed,
        reason,
        orderQty,
        salad_bar_bay: item.salad_bar_bay
      });
    }
  }
  return { upcomingCount: upcomingDays.length, byVendor, adaptiveByItem };
}

let realtimeChannel = null;
let syncTimer = null;

export function startCloudSync(onSynced) {
  if (!sb) return;
  const triggerSync = () => {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
      if (!navigator.onLine) return;
      try {
        await loadAll();
        if (onSynced) onSynced();
      } catch (_) {}
    }, 600);
  };

  if (!realtimeChannel) {
    realtimeChannel = sb
      .channel('core_kms_live')
      .on('postgres_changes', { event: '*', schema: 'public' }, (payload) => {
        if (String(payload.table || '').startsWith('core_')) triggerSync();
      })
      .subscribe();
  }

  if (!window._coreSyncBound) {
    window._coreSyncBound = true;
    window.addEventListener('online', triggerSync);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') triggerSync();
    });
    setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) triggerSync();
    }, 60000);
  }
}

export async function restoreBackupToCloud(payload) {
  if (!sb) throw new Error('Supabase not configured');
  const d = payload?.data || payload;
  const tables = [
    ['core_inventory', 'id'],
    ['core_recipes', 'id'],
    ['core_menu_plan', 'service_date'],
    ['core_transactions', 'id'],
    ['core_temp_logs', 'log_date'],
    ['core_purchase_orders', 'id'],
    ['core_storage_tags', 'id'],
    ['core_cleaning_logs', 'period_key']
  ];
  for (const [table, conflictCol] of tables) {
    const rows = d[table];
    if (Array.isArray(rows) && rows.length) {
      const { error } = await sb.from(table).upsert(rows, { onConflict: conflictCol });
      if (error) throw new Error(`${table}: ${error.message}`);
    }
  }
  await loadAll();
}

export async function updateItemZone(item_id, zone) {
  const { error } = await sb.from('core_inventory').update({ zone }).eq('id', item_id);
  if (error) throw error;
  await loadAll();
}

export async function updateRecipeIngredients(recipe_id, ingredients) {
  const { error } = await sb.from('core_recipes').update({ ingredients }).eq('id', recipe_id);
  if (error) throw error;
  await loadAll();
}

export async function saveBlindAudit(entries, auditor = 'WC') {
  const rows = [];
  const affected = [];
  for (const e of entries) {
    const item = state.inventory.find(i => i.id === e.item_id);
    if (!item) continue;
    const expected = r2(item.on_hand);
    const actual = r2(e.actual);
    const delta = r2(actual - expected);
    if (Math.abs(delta) < 0.01) continue;
    rows.push({
      service_date: todayStr(),
      item_id: item.id,
      tx_type: 'AUDIT_ADJ',
      qty: delta,
      note: `Blind Audit (${auditor}): ${expected} -> ${actual} ${item.unit}`
    });
    affected.push(item.id);
  }
  if (!rows.length) return 0;
  const { error } = await sb.from('core_transactions').insert(rows);
  if (error) throw error;
  await loadAll();
  await syncInventoryOnHand(affected);
  return rows.length;
}


export async function saveSetting(key, value) {
  state.settings[key] = value;
  const { error } = await sb
    .from('core_settings')
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) throw error;
}

export async function logSentPO(vendor, lines) {
  const { error } = await sb.from('core_purchase_orders').insert({ vendor, status: 'SENT', lines });
  if (error) throw error;
  await loadAll();
}

function isUsHoliday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  const dow = dt.getUTCDay();
  const nthDow = Math.ceil(d / 7);
  const fixed = [`${y}-01-01`, `${y}-06-19`, `${y}-07-04`, `${y}-11-11`, `${y}-12-24`, `${y}-12-25`];
  if (fixed.includes(dateStr)) return true;
  if (m === 1 && dow === 1 && nthDow === 3) return true;
  if (m === 5 && dow === 1 && d > 24) return true;
  if (m === 9 && dow === 1 && nthDow === 1) return true;
  if (m === 11 && dow === 4 && nthDow === 4) return true;
  if (m === 11 && dow === 5 && d >= 23 && d <= 29) return true;
  return false;
}

export function getWeeklyOrderBannerInfo(refDate = null) {
  const today = refDate || todayStr();
  const dt = new Date(`${today}T12:00:00`);
  const dow = dt.getDay();
  const monday = addDays(today, dow === 0 ? -6 : 1 - dow);
  const friday = addDays(monday, 4);
  const closedSet = new Set(state.menu.filter(m => m.status === 'CLOSED').map(m => m.service_date));

  let targetSendDay = friday;
  for (let offset = 4; offset >= 0; offset--) {
    const candidate = addDays(monday, offset);
    if (!isUsHoliday(candidate) && !closedSet.has(candidate)) {
      targetSendDay = candidate;
      break;
    }
  }

  if (today < targetSendDay) return null;

  const nextMon = addDays(monday, 7);
  const nextWeekDates = [0, 1, 2, 4].map(o => addDays(nextMon, o));
  if (nextWeekDates.every(d => closedSet.has(d) || isUsHoliday(d))) return null;

  const sentThisWeek = new Set(
    state.pos
      .filter(p => p.status === 'SENT' && String(p.created_at || '').slice(0, 10) >= monday)
      .map(p => p.vendor)
  );

  const po = computePoSuggestions();
  const pendingVendors = Object.entries(po.byVendor)
    .filter(([vendor, lines]) => lines.length > 0 && !sentThisWeek.has(vendor))
    .map(([vendor, lines]) => ({ vendor, lines }));

  if (!pendingVendors.length) return null;

  return {
    today,
    targetSendDay,
    friday,
    shiftedEarly: targetSendDay !== friday,
    upcomingCount: po.upcomingCount,
    pendingVendors
  };
}

export async function dispatchVendorOrderEmail(vendor, lines, upcomingCount) {
  const defaultEmails = 'amy.tebay@use.salvationarmy.org, darlene.means@use.salvationarmy.org';
  const to = (localStorage.getItem('core_order_emails') || state.settings?.order_emails || defaultEmails).trim();
  const mode = localStorage.getItem('core_mail_mode') || 'mailto';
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

  try { await navigator.clipboard.writeText(`${subject}\n\n${body}`); } catch (_) {}
  if (mode === 'gmail') {
    window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`, '_blank');
  } else {
    window.location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
  try { await logSentPO(vendor, lines); } catch (_) {}
}

export async function recalculateSaladBarDays(rateMap, scaleByServed = true) {
  const servedDays = state.menu
    .filter(m => m.status === 'SERVED')
    .sort((a, b) => a.service_date.localeCompare(b.service_date));
  if (!servedDays.length) return { inserted: 0, days: 0 };

  const existingKeys = new Set(
    state.transactions
      .filter(t => t.tx_type === 'SALAD_BAR_USE')
      .map(t => `${t.service_date}::${t.item_id}`)
  );

  const rows = [];
  const affected = new Set();
  const touchedDays = new Set();

  for (const day of servedDays) {
    const mult = scaleByServed && Number(day.served_portions || 0) > 0
      ? Number(day.served_portions) / 40
      : 1;
    for (const [itemId, rawRate] of Object.entries(rateMap)) {
      const rate = Number(rawRate || 0);
      if (rate <= 0) continue;
      if (existingKeys.has(`${day.service_date}::${itemId}`)) continue;
      const qty = r2(rate * mult);
      if (qty <= 0) continue;
      rows.push({
        service_date: day.service_date,
        item_id: itemId,
        tx_type: 'SALAD_BAR_USE',
        qty,
        note: 'Salad Bar Recalc'
      });
      affected.add(itemId);
      touchedDays.add(day.service_date);
    }
  }

  if (!rows.length) return { inserted: 0, days: 0 };
  const { error } = await sb.from('core_transactions').insert(rows);
  if (error) throw error;
  await loadAll();
  await syncInventoryOnHand([...affected]);
  return { inserted: rows.length, days: touchedDays.size };
}

export async function undoSaladBarRecalc() {
  const recalcRows = state.transactions.filter(
    t => t.tx_type === 'SALAD_BAR_USE' && t.note === 'Salad Bar Recalc'
  );
  if (!recalcRows.length) return 0;
  const affected = [...new Set(recalcRows.map(r => r.item_id))];
  const { error } = await sb
    .from('core_transactions')
    .delete()
    .eq('tx_type', 'SALAD_BAR_USE')
    .eq('note', 'Salad Bar Recalc');
  if (error) throw error;
  await loadAll();
  await syncInventoryOnHand(affected);
  return recalcRows.length;
}


export function getActiveSaladPan(itemName) {
  const tag = state.tags.find(
    t => t.status === 'ACTIVE' && t.category === 'Salad Bar Pan' && t.item_name === itemName
  );
  if (!tag) return null;
  const m = String(tag.qty_label || '').match(/[\d.]+/);
  return {
    tag,
    qty: m ? r2(Number(m[0])) : 0,
    prep_date: tag.prep_date,
    use_by_date: tag.use_by_date
  };
}

export function computeLearnedSaladBarRates() {
  const history = state.settings?.salad_bar_pan_history || {};
  const acc = {};
  for (const [, dayMap] of Object.entries(history)) {
    if (!dayMap || typeof dayMap !== 'object') continue;
    for (const [itemId, rec] of Object.entries(dayMap)) {
      if (!acc[itemId]) acc[itemId] = { normSum: 0, days: 0, consumed: 0, discarded: 0 };
      const c = Math.max(0, Number(rec.consumed || 0));
      const d = Math.max(0, Number(rec.discarded || 0));
      const patrons = Math.max(10, Number(rec.patrons || 40));
      if (c > 0 || Number(rec.opened || 0) > 0 || Number(rec.prevLeft || 0) > 0) {
        acc[itemId].normSum += c * (40 / patrons);
        acc[itemId].days += 1;
        acc[itemId].consumed += c;
        acc[itemId].discarded += d;
      }
    }
  }
  const out = {};
  for (const [id, v] of Object.entries(acc)) {
    out[id] = {
      avgPerDay: v.days ? r2(v.normSum / v.days) : 0,
      daysTracked: v.days,
      totalConsumed: r2(v.consumed),
      totalDiscarded: r2(v.discarded)
    };
  }
  return out;
}
