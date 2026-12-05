import { randomUUID } from 'crypto';
import { createClient } from '@supabase/supabase-js';

// Server-side proxy for the EDS "Create Indent" page (Engineers raising their own spare-part
// indents). Same reasoning as api/material-testing.js: the PFMS production project
// (zpkikvgmmbtekbcuqahf) has RLS enabled on every pfms_* table with no anon policy, so this
// goes through the service_role key here instead of the browser's anon key.
//
// Writes land in the SAME pfms_indent_generation table Purchase-FMS-Supabase's own
// Create-Indent page writes to (see Purchase-FMS-Supabase/app/api/create-indent/route.ts,
// whose insertIndent logic this mirrors) — just tagged source_system: 'EDS' and scoped by
// createdBy so engineers only ever see their own.
//
// Required env (Vercel project settings):
//   VITE_PFMS_SUPABASE_URL           (shared with the browser client, same value)
//   PFMS_SUPABASE_SERVICE_ROLE_KEY   (server-only — never give this a VITE_ prefix)
//   VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY  (LTO project, for the lto_items catalog —
//     already public/anon, no RLS block there, so no service-role key needed for it)

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const getAdmin = () => {
  const url = process.env.VITE_PFMS_SUPABASE_URL;
  const key = process.env.PFMS_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new HttpError(500, 'Server is missing VITE_PFMS_SUPABASE_URL / PFMS_SUPABASE_SERVICE_ROLE_KEY');
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
};

const getLto = () => {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new HttpError(500, 'Server is missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY');
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
};

const STORAGE_BUCKET = 'pfms-purchase-fms';
const STORAGE_FOLDER = 'indents';

// PostgREST caps a response at 1000 rows, so page through with .range().
async function fetchAll(build) {
  const PAGE = 1000;
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

async function listDropdowns(admin, lto) {
  const [dropdownRows, itemRows] = await Promise.all([
    admin.from('pfms_dropdown').select('category, value').in('category', ['Wharehouse', 'UOM']),
    // Category belongs to the item's common item (lto_item_commons, shared by its Basic / Lite / UT items).
    fetchAll(() => lto.from('lto_items').select('item_name, item_code, lto_item_commons(item_category)').order('item_name')),
  ]);
  if (dropdownRows.error) throw dropdownRows.error;

  const byCategory = (cat) =>
    [...new Set((dropdownRows.data || []).filter((r) => r.category === cat).map((r) => r.value).filter(Boolean))];

  const dropdownData = (itemRows || [])
    .filter((r) => r.item_name)
    .map((r) => ({
      itemName: (r.item_name || '').trim(),
      itemCode: (r.item_code || '').trim(),
      category: (r.lto_item_commons?.item_category || '').trim(),
    }));

  return {
    warehouses: byCategory('Wharehouse'),
    uoms: byCategory('UOM'),
    dropdownData,
  };
}

// One pfms_indent_generation row -> the flat record shape the page renders.
function mapRow(row) {
  return {
    id: row.id,
    indentNumber: row.indentNo || '',
    status: row.status === 'pending' ? 'pending' : 'completed',
    data: {
      indentNumber: row.indentNo || '',
      createdBy: row.createdBy || '',
      category: row.category || '',
      itemName: row.itemName || '',
      itemCode: row.itemCode || '',
      quantity: row.quantity ?? '',
      uom: row.uom || '',
      warehouseLocation: row.warehouseLocation || '',
      leadTime: row.leadTime ?? '',
      status: row.status || '',
      currentStage: row.current_stage || '',
      attachment: row.attachment || '',
      createdAt: row.createdAt || row.timestamp || '',
    },
  };
}

async function listRows(admin, q) {
  // Admins track every EDS-sourced indent (scope=all); engineers only ever see their own.
  // Single unified list (no Pending/History split) — the Stage filter on the frontend
  // narrows by current_stage instead.
  const scope = String(q.scope || '').trim();
  const engineerName = String(q.engineerName || '').trim();
  if (scope !== 'all' && !engineerName) throw new HttpError(400, 'engineerName is required');

  const search = String(q.search || '').trim().toLowerCase();
  const stage = String(q.stage || '').trim();

  const rows = await fetchAll(() => {
    let query = admin.from('pfms_indent_generation').select('*').eq('source_system', 'EDS');
    if (scope !== 'all') query = query.eq('createdBy', engineerName);
    return query.order('createdAt', { ascending: false });
  });

  const mapped = rows.map(mapRow);

  const matches = (r) => {
    if (stage && r.data.currentStage !== stage) return false;
    if (!search) return true;
    const d = r.data;
    return [d.indentNumber, d.itemName, d.itemCode, d.category, d.createdBy].some((v) => String(v || '').toLowerCase().includes(search));
  };

  const stageOptions = [...new Set(mapped.map((r) => r.data.currentStage).filter(Boolean))];
  return { rows: mapped.filter(matches), stageOptions };
}

// Verbatim port of Purchase-FMS-Supabase app/api/helper/plannedCalculator.ts
// (calculatePlannedTime / getLocalTimestamp) — same TAT/holiday logic, so an indent raised
// from EDS stamps the same plannedIndentApproval the Purchase system would.
const OFFICE_HOURS = { startHour: 9, startMinute: 30, endHour: 18, endMinute: 30 };

function getLocalTimestamp(dateInput) {
  const date = dateInput ? new Date(dateInput) : new Date();
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().replace('Z', '');
}

const normalizeStageKey = (name) =>
  String(name).trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '');

function isNonWorkingDay(date, holidaySet) {
  if (date.getDay() === 0) return true;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return holidaySet.has(`${y}-${m}-${d}`);
}

function advanceToNextWorkingDayStart(date, holidaySet) {
  date.setDate(date.getDate() + 1);
  date.setHours(OFFICE_HOURS.startHour, OFFICE_HOURS.startMinute, 0, 0);
  while (isNonWorkingDay(date, holidaySet)) date.setDate(date.getDate() + 1);
}

function snapToWorkingShiftWindow(date, holidaySet) {
  if (isNonWorkingDay(date, holidaySet)) {
    advanceToNextWorkingDayStart(date, holidaySet);
    return;
  }
  const minutesOfDay = date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60;
  const shiftStart = OFFICE_HOURS.startHour * 60 + OFFICE_HOURS.startMinute;
  const shiftEnd = OFFICE_HOURS.endHour * 60 + OFFICE_HOURS.endMinute;
  if (minutesOfDay < shiftStart) date.setHours(OFFICE_HOURS.startHour, OFFICE_HOURS.startMinute, 0, 0);
  else if (minutesOfDay >= shiftEnd) advanceToNextWorkingDayStart(date, holidaySet);
}

async function calculatePlannedTime(admin, stageName) {
  const normKey = normalizeStageKey(stageName);
  let tatMinutes = 0;
  try {
    const { data } = await admin.from('pfms_tat').select('stage_name, duration_in_minutes');
    const match = (data || []).find((row) => normalizeStageKey(row.stage_name || '') === normKey);
    if (match && typeof match.duration_in_minutes === 'number') tatMinutes = match.duration_in_minutes;
  } catch (err) {
    console.error('Error fetching TAT in calculatePlannedTime:', err);
  }
  if (!tatMinutes || tatMinutes <= 0) tatMinutes = 24 * 60;

  const holidaySet = new Set();
  try {
    const { data } = await admin.from('pfms_holidays').select('holiday_date');
    (data || []).forEach((row) => {
      const d = row.holiday_date ? String(row.holiday_date).split('T')[0].trim() : '';
      if (d) holidaySet.add(d);
    });
  } catch (err) {
    console.error('Error fetching holidays in calculatePlannedTime:', err);
  }

  const curr = new Date();
  snapToWorkingShiftWindow(curr, holidaySet);
  const shiftEnd = OFFICE_HOURS.endHour * 60 + OFFICE_HOURS.endMinute;
  let remaining = Math.round(tatMinutes);
  while (remaining > 0) {
    const nowMin = curr.getHours() * 60 + curr.getMinutes() + curr.getSeconds() / 60;
    const availableToday = Math.max(0, shiftEnd - nowMin);
    if (remaining <= availableToday) {
      curr.setMinutes(curr.getMinutes() + remaining);
      remaining = 0;
    } else {
      remaining -= availableToday;
      advanceToNextWorkingDayStart(curr, holidaySet);
    }
  }
  return getLocalTimestamp(curr);
}

async function getPurchaserMap(lto, itemNames) {
  const uniqueNames = Array.from(new Set(itemNames.filter(Boolean)));
  const map = {};
  if (uniqueNames.length === 0) return map;
  // Purchaser belongs to the item's common item (lto_item_commons).
  const { data, error } = await lto.from('lto_items').select('item_name, lto_item_commons(purchaser)').in('item_name', uniqueNames);
  if (error) throw error;
  (data || []).forEach((r) => { map[(r.item_name || '').trim()] = r.lto_item_commons?.purchaser || null; });
  return map;
}

async function insertIndent(admin, lto, body) {
  const { createdBy, warehouseLocation, leadTime, attachment, items } = body;

  if (!createdBy) throw new HttpError(400, 'createdBy is required');
  if (!items || items.length === 0) throw new HttpError(400, 'No items provided');

  const { data: generatedIds, error: seqError } = await admin.rpc('pfms_generate_next_indent_no', {
    batch_size: items.length,
  });
  if (seqError) throw seqError;

  const plannedIndentApproval = await calculatePlannedTime(admin, 'indent-approval');
  const now = getLocalTimestamp();
  const purchaserMap = await getPurchaserMap(lto, items.map((item) => item.itemName));

  const rowsToInsert = items.map((item, idx) => ({
    id: randomUUID(),
    timestamp: now,
    createdAt: now,
    updatedAt: now,
    indentNo: generatedIds[idx],
    createdBy,
    category: item.category,
    itemName: item.itemName,
    quantity: item.quantity,
    warehouseLocation,
    itemCode: item.itemCode || null,
    leadTime: leadTime || null,
    uom: item.uom || null,
    attachment: attachment || null,
    status: 'pending',
    plannedIndentApproval,
    purchaser: purchaserMap[item.itemName?.trim()] ?? null,
    source_system: 'EDS',
    current_stage: 'Indent Raised',
  }));

  const { error: insertError } = await admin.from('pfms_indent_generation').insert(rowsToInsert);
  if (insertError) throw insertError;

  return { generatedIds };
}

// Browser uploads the file straight to Storage with this one-time token, same pattern as
// api/material-testing.js's createUploadUrl (bucket is Vercel's ~4.5MB body limit workaround).
async function createUploadUrl(admin, { prefix, fileName }) {
  const ext = String(fileName || '').split('.').pop().replace(/[^a-zA-Z0-9]/g, '') || 'bin';
  const safePrefix = String(prefix || 'IND').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const path = `${STORAGE_FOLDER}/${safePrefix}_${Date.now()}.${ext}`;
  const { data, error } = await admin.storage.from(STORAGE_BUCKET).createSignedUploadUrl(path);
  if (error) throw error;
  const { data: urlData } = admin.storage.from(STORAGE_BUCKET).getPublicUrl(path);
  return { bucket: STORAGE_BUCKET, path: data.path || path, token: data.token, publicUrl: urlData.publicUrl || '' };
}

export default async function handler(req, res) {
  try {
    const admin = getAdmin();
    const action = String(req.query?.action || '');

    if (req.method === 'GET' && action === 'dropdowns') return res.status(200).json(await listDropdowns(admin, getLto()));
    if (req.method === 'GET' && action === 'list') return res.status(200).json(await listRows(admin, req.query || {}));
    if (req.method === 'POST' && action === 'upload-url') return res.status(200).json(await createUploadUrl(admin, req.body || {}));
    if (req.method === 'POST' && action === 'insertIndent') return res.status(200).json(await insertIndent(admin, getLto(), req.body || {}));

    throw new HttpError(404, 'Not found');
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error('create-indent api error:', err);
    return res.status(status).json({ error: err.message || 'Internal error' });
  }
}
