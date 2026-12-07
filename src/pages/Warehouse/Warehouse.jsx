import React, { useState, useEffect, useMemo } from 'react';
import { RefreshCw, Warehouse as WarehouseIcon } from 'lucide-react';
import toast from 'react-hot-toast';
import ModalWrapper from '../../components/ModalWrapper';
import { StatusTabs, FilterSearch, FilterChips, ColumnSelector, DataTable, StatusBadge, filterControlClass, ControlsToggle, controlsClass } from '../../components/shared';
import formatDate from '../../utils/formatDate';
import { supabase } from '../../lib/supabase/client';
import { fetchEngineerNames } from '../../lib/supabase/engineers';
import { computeStagePlanned } from '../../lib/supabase/stagePlanning';
import { useStageList, PAGE_SIZES } from '../../hooks/use-stage-list';

// Admin-only stage (route guard in app/routes.jsx). Same flow as the SSS Warehouse page:
//   Pending = warranty_check.warehouse_planned set and no sss_warehouse row yet (Process)
//   History = a booking exists (Re-Assign until the engineer submits Repair Status)
// Both come from flat SQL views (Database/07_warehouse_views.sql), newest Planned first.
const VIEWS = { pending: 'engg_v_warehouse_pending', history: 'engg_v_warehouse_history' };
const ORDER = {
  pending: [{ column: 'planned', ascending: false, nullsFirst: false }],
  history: [{ column: 'planned', ascending: false, nullsFirst: false }],
};
const FILTERS = [
  { key: 'priority', column: 'priority', label: 'Priority', allLabel: 'All Priorities' },
  { key: 'assignedEngineer', column: 'assigned_engineer', label: 'Engineer', allLabel: 'All Engineers' },
];
const COLUMNS = [
  { key: 'planned', label: 'Planned', defaultVisible: true },
  { key: 'ticketId', label: 'Ticket-ID', defaultVisible: true },
  { key: 'sourceOfEnquiry', label: 'Source of enquiry', defaultVisible: true, tabs: ['pending'] },
  { key: 'callType', label: 'Call type', defaultVisible: true, tabs: ['pending'] },
  { key: 'enquiryReceiverName', label: 'Receiver Name', defaultVisible: true, tabs: ['pending'] },
  { key: 'companyName', label: 'Company Name', defaultVisible: true },
  { key: 'clientName', label: 'Client Name', defaultVisible: true },
  { key: 'machineName', label: 'Machine Name', defaultVisible: true },
  { key: 'assignedEngineer', label: 'Assigned Engineer', defaultVisible: true, tabs: ['history'] },
  { key: 'priority', label: 'Priority', defaultVisible: true, tabs: ['history'] },
  { key: 'dateOfRepair', label: 'Date of Repair', defaultVisible: true, tabs: ['history'] },
  { key: 'remarks', label: 'Remarks', defaultVisible: true, tabs: ['history'] },
  { key: 'actual', label: 'Actual', defaultVisible: true, tabs: ['history'] },
  { key: 'delay', label: 'Delay', defaultVisible: true, tabs: ['history'] },
];
const PRIORITY_TONE = { high: 'danger', medium: 'warning' };

const formatDateTime = (v) => {
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d.getTime())) return String(v);
  return `${formatDate(v)} ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}`;
};

// minutes -> "2d 3h", "-1h 5m" ... (negative = on time / early)
const formatDelay = (m) => {
  if (m == null || m === '') return '';
  const n = Math.round(Number(m));
  if (!Number.isFinite(n)) return '';
  const abs = Math.abs(n);
  const parts = [];
  if (abs >= 1440) parts.push(`${Math.floor(abs / 1440)}d`);
  if (abs % 1440 >= 60) parts.push(`${Math.floor((abs % 1440) / 60)}h`);
  if (abs < 1440 && abs % 60) parts.push(`${abs % 60}m`);
  if (!parts.length) parts.push('0m');
  return `${n < 0 ? '-' : ''}${parts.join(' ')}`;
};

const mapRow = (r) => ({
  ticketId: r.ticket_id || '',
  ticketUuid: r.ticket_uuid || '',
  planned: r.planned || '',
  sourceOfEnquiry: r.source_of_enquiry || '',
  callType: r.call_type || '',
  enquiryReceiverName: r.enquiry_receiver_name || '',
  companyName: r.company_name || '',
  clientName: r.client_name || '',
  machineName: r.machine_name || '',
  warehouseId: r.warehouse_id || null,
  assignedEngineer: r.assigned_engineer || '',
  priority: r.priority || '',
  dateOfRepair: r.date_of_repair || '',
  remarks: r.remarks || '',
  actual: r.created_at || '',
  delayMinutes: r.delay_minutes,
  locked: !!r.locked,
});

const Cell = ({ children, title, className = '' }) => (
  <td className={`px-3.5 py-2 text-xs text-foreground align-middle ${className}`}>
    <div className="max-w-[260px] truncate" title={title ?? (typeof children === 'string' ? children : undefined)}>
      {children}
    </div>
  </td>
);

function renderCell(key, t) {
  switch (key) {
    case 'ticketId':
      return <td key={key} className="px-3.5 py-2 whitespace-nowrap align-middle"><span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-xs font-semibold text-foreground">{t.ticketId}</span></td>;
    case 'planned':
    case 'actual':
      return <Cell key={key}>{formatDateTime(t[key]) || '-'}</Cell>;
    case 'dateOfRepair':
      return <Cell key={key}>{t.dateOfRepair ? formatDate(t.dateOfRepair) : '-'}</Cell>;
    case 'priority':
      return (
        <td key={key} className="px-3.5 py-2 align-middle">
          <StatusBadge tone={PRIORITY_TONE[String(t.priority).toLowerCase()] || 'success'}>{t.priority || 'Low'}</StatusBadge>
        </td>
      );
    case 'delay':
      return <Cell key={key}>{formatDelay(t.delayMinutes) || '-'}</Cell>;
    case 'clientName':
      return <Cell key={key} className="font-semibold">{t.clientName || '-'}</Cell>;
    default:
      return <Cell key={key}>{t[key] || '-'}</Cell>;
  }
}

export default function Warehouse() {
  // Phones: the toolbar controls fold away behind the slider button (closed by default).
  const [controlsOpen, setControlsOpen] = useState(false);
  const [selected, setSelected] = useState(null); // { ticket, reassign }
  const [engineerList, setEngineerList] = useState([]);

  const list = useStageList({
    key: 'warehouse',
    views: VIEWS,
    filters: FILTERS,
    columns: COLUMNS,
    order: ORDER,
  });

  useEffect(() => {
    fetchEngineerNames().then(setEngineerList).catch((e) => console.error('Error fetching engineers:', e));
  }, []);

  const isPending = list.tab === 'pending';
  const rows = useMemo(() => list.rows.map(mapRow), [list.rows]);
  const headers = [...(isPending ? ['Action'] : ['Actions']), ...list.activeColumns.map((c) => c.label)];

  const actionButton = (t) => (isPending ? (
    <button
      type="button"
      onClick={() => setSelected({ ticket: t, reassign: false })}
      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
    >
      <WarehouseIcon size={13} aria-hidden="true" />
      Process
    </button>
  ) : t.locked ? (
    <button
      type="button"
      disabled
      title="Repair Status is already submitted, so this ticket is locked"
      className="inline-flex h-8 items-center rounded-md border border-input px-3 text-xs font-semibold text-muted-foreground opacity-60"
    >
      Locked
    </button>
  ) : (
    <button
      type="button"
      onClick={() => setSelected({ ticket: t, reassign: true })}
      className="inline-flex h-8 items-center rounded-md border border-input bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
    >
      Re-Assign
    </button>
  ));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <StatusTabs tabs={list.tabs} activeTab={list.tab} onChange={list.setTab} label="Warehouse views" />
        <ControlsToggle open={controlsOpen} onToggle={() => setControlsOpen((o) => !o)} />
        <div className={controlsClass(controlsOpen)}>
          <FilterSearch
            value={list.search}
            onChange={list.setSearch}
            placeholder="Search ticket, client, company, phone..."
            className="min-w-[220px] flex-1"
          />
          {FILTERS.map((f) => (
            <select
              key={f.key}
              aria-label={f.label}
              value={list.filterValues[f.key]}
              onChange={(e) => list.setFilter(f.key, e.target.value)}
              className={`${filterControlClass} !w-auto min-w-[140px] max-w-[200px]`}
            >
              <option value="all">{f.allLabel}</option>
              {list.filterOptions[f.key].map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          ))}
          <button
            type="button"
            onClick={list.reload}
            disabled={list.fetching}
            aria-label="Refresh"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-input bg-card text-sm text-foreground transition-colors hover:bg-accent disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${list.fetching ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
          <ColumnSelector {...list.columnPanel} />
        </div>
      </div>
      <FilterChips chips={list.chips} onClearAll={list.clearAll} />

      <div className="min-h-0 flex-1">
        <DataTable
          ariaLabel={isPending ? 'Pending warehouse bookings' : 'Warehouse history'}
          headers={headers}
          data={rows}
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          emptyTitle={list.chips.length ? 'No tickets match these filters' : isPending ? 'No pending warehouse repair bookings' : 'No warehouse history entries'}
          currentPage={list.page}
          totalPages={list.totalPages}
          itemsPerPage={list.pageSize}
          totalResults={list.total}
          onPageChange={list.setPage}
          onItemsPerPageChange={list.setPageSize}
          itemsPerPageOptions={PAGE_SIZES}
          renderRow={(t) => (
            <tr key={t.ticketId} className="transition-colors">
              <td className="px-3.5 py-2 align-middle">{actionButton(t)}</td>
              {list.activeColumns.map((c) => renderCell(c.key, t))}
            </tr>
          )}
          renderCard={(t) => (
            <div key={t.ticketId} className="space-y-2 rounded-lg border bg-card p-3 text-xs shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="rounded bg-secondary px-1.5 py-0.5 font-mono font-semibold">{t.ticketId}</span>
                  <p className="mt-1 text-muted-foreground">Planned: {formatDateTime(t.planned) || 'N/A'}</p>
                </div>
                {actionButton(t)}
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-t pt-2">
                <div><dt className="text-muted-foreground">Client</dt><dd className="font-semibold">{t.clientName || 'N/A'}</dd></div>
                <div><dt className="text-muted-foreground">Company</dt><dd className="font-semibold">{t.companyName || 'N/A'}</dd></div>
                <div className="col-span-2"><dt className="text-muted-foreground">Machine</dt><dd>{t.machineName || 'N/A'}</dd></div>
                {!isPending && (
                  <>
                    <div><dt className="text-muted-foreground">Engineer</dt><dd className="font-semibold">{t.assignedEngineer || 'N/A'}</dd></div>
                    <div><dt className="text-muted-foreground">Priority</dt><dd>{t.priority || 'Low'}</dd></div>
                    <div><dt className="text-muted-foreground">Date of Repair</dt><dd>{t.dateOfRepair ? formatDate(t.dateOfRepair) : 'N/A'}</dd></div>
                    <div><dt className="text-muted-foreground">Delay</dt><dd>{formatDelay(t.delayMinutes) || 'N/A'}</dd></div>
                    {t.remarks && <div className="col-span-2 rounded bg-secondary p-2"><dt className="text-muted-foreground">Remarks</dt><dd className="italic">{t.remarks}</dd></div>}
                  </>
                )}
              </dl>
            </div>
          )}
        />
      </div>

      {selected && (
        <BookingModal
          key={selected.ticket.ticketId}
          ticket={selected.ticket}
          reassign={selected.reassign}
          engineerList={engineerList}
          onClose={() => setSelected(null)}
          onSaved={list.reload}
        />
      )}
    </div>
  );
}

const inputCls = 'block w-full text-xs bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all';
const labelCls = 'text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1 block';

// Process (new booking) and Re-Assign (edit it) share this form, exactly like the SSS page.
function BookingModal({ ticket, reassign, engineerList, onClose, onSaved }) {
  const [form, setForm] = useState({
    assignedEngineer: reassign ? ticket.assignedEngineer : '',
    priority: reassign ? ticket.priority : '',
    dateOfRepair: reassign ? String(ticket.dateOfRepair || '').slice(0, 10) : '',
    remarks: reassign ? ticket.remarks : '',
  });
  const [submitting, setSubmitting] = useState(false);
  const set = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.assignedEngineer) {
      toast.error('Please assign an engineer.');
      return;
    }
    setSubmitting(true);
    try {
      // The booking IS the readiness event for the Repair Status stage.
      const repairPlanned = await computeStagePlanned('enggDsbRepairStatus', { warehouseSubmittedAt: new Date() });
      const payload = {
        assigned_engineer: form.assignedEngineer,
        priority: form.priority || null,
        date_of_repair: form.dateOfRepair || null,
        remarks: form.remarks || null,
        engg_dsb_repair_status_planned: repairPlanned,
      };
      let error;
      if (reassign) {
        // Re-check the lock: the engineer may have submitted Repair Status meanwhile.
        const { data: done, error: lockErr } = await supabase
          .from('engg_dsb_repair_status').select('warehouse_id').eq('warehouse_id', ticket.warehouseId).limit(1);
        if (lockErr) throw lockErr;
        if ((done || []).length > 0) {
          toast.error('Repair Status is already submitted for this ticket, so it can no longer be re-assigned.');
          onClose();
          onSaved();
          return;
        }
        ({ error } = await supabase.from('sss_warehouse').update(payload).eq('id', ticket.warehouseId));
      } else {
        ({ error } = await supabase.from('sss_warehouse').insert({
          ticket_id: ticket.ticketId,
          ticket_uuid: ticket.ticketUuid,
          ...payload,
        }));
      }
      if (error) throw error;
      toast.success(reassign ? 'Ticket re-assigned successfully' : 'Warehouse process details saved successfully');
      onClose();
      onSaved();
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Failed to submit details');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalWrapper isOpen onClose={onClose} title={`${reassign ? 'Re-Assign' : 'Process'} Warehouse Booking: ${ticket.ticketId}`} maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className={labelCls}>Assigned Engineer *</label>
          <select value={form.assignedEngineer} onChange={(e) => set('assignedEngineer', e.target.value)} required className={inputCls}>
            <option value="">Select Engineer</option>
            {engineerList.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls}>Priority</label>
          <select value={form.priority} onChange={(e) => set('priority', e.target.value)} className={inputCls}>
            <option value="">Select Priority</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>
        </div>
        <div>
          <label className={labelCls}>Date of Repair</label>
          <input type="date" value={form.dateOfRepair} onChange={(e) => set('dateOfRepair', e.target.value)} className={inputCls} />
        </div>
        <div>
          <label className={labelCls}>Remarks</label>
          <textarea value={form.remarks} onChange={(e) => set('remarks', e.target.value)} rows={3} placeholder="Enter remarks..." className={inputCls} />
        </div>
        <div className="flex justify-end gap-2 border-t pt-4">
          <button type="button" onClick={onClose} disabled={submitting} className="inline-flex h-9 items-center rounded-md border border-input bg-card px-4 text-xs font-semibold hover:bg-accent disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={submitting} className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
            {submitting ? 'Submitting...' : 'Submit'}
          </button>
        </div>
      </form>
    </ModalWrapper>
  );
}
