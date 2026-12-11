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
  cleaning: []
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
  const [inv, rec, men, tx, tmp, po, tag, cln] = await Promise.all([
    sb.from('core_inventory').select('*').order('zone').order('name'),
    sb.from('core_recipes').select('*').order('name'),
    sb.from('core_menu_plan').select('*').order('service_date'),
    sb.from('core_transactions').select('*').order('service_date', { ascending: false }),
    sb.from('core_temp_logs').select('*').order('log_date', { ascending: false }),
    sb.from('core_purchase_orders').select('*').order('created_at', { ascending: false }),
    sb.from('core_storage_tags').select('*').order('use_by_date', { ascending: true }),
    sb.from('core_cleaning_logs').select('*')
  ]);
  for (const res of [inv, rec, men, tx, tmp, po, tag, cln]) {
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

export async function saveEodEntry({ service_date, cooked_portions, served_portions, eod_notes, txRows, leftoverTag }) {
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

export async function updateBaseline(item_id, baseline_qty, par) {
  const { error } = await sb
    .from('core_inventory')
    .update({ baseline_qty: r2(baseline_qty), par: r2(par) })
    .eq('id', item_id);
  if (error) throw error;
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

  const saladTx = state.transactions.filter(t => t.tx_type === 'SALAD_BAR_USE');
  const saladDays = new Set(saladTx.map(t => t.service_date)).size;
  const saladBurn = {};
  if (saladDays > 0 && upcomingDays.length > 0) {
    for (const t of saladTx) {
      saladBurn[t.item_id] = (saladBurn[t.item_id] || 0) + Math.abs(Number(t.qty || 0));
    }
    for (const id of Object.keys(saladBurn)) {
      saladBurn[id] = (saladBurn[id] / saladDays) * upcomingDays.length;
    }
  }

  const byVendor = {};
  for (const item of state.inventory) {
    const plannedNeed = r2((bomDemand[item.id] || 0) + (saladBurn[item.id] || 0));
    const target = Math.max(Number(item.par || 0), plannedNeed + Number(item.par || 0) * 0.5);
    const shortfall = r2(target - Number(item.on_hand || 0));
    if (shortfall > 0.05) {
      const orderQty = Math.ceil(shortfall);
      if (!byVendor[item.vendor]) byVendor[item.vendor] = [];
      byVendor[item.vendor].push({
        id: item.id, name: item.name, unit: item.unit,
        on_hand: item.on_hand, par: item.par, plannedNeed, orderQty,
        salad_bar_bay: item.salad_bar_bay
      });
    }
  }
  return { upcomingCount: upcomingDays.length, byVendor };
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
