import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Plus, FileText, Upload, X, Loader2 } from 'lucide-react';
import ModalWrapper from '../../components/ModalWrapper';
import { FilterSearch, FilterChips, DataTable, StatusBadge, filterControlClass } from '../../components/shared';
import toast from 'react-hot-toast';
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { pfmsSupabase } from '../../lib/supabase/pfmsClient';
import { useAuthStore } from '../../store/authStore';
import { useDebounced } from '../../hooks/use-stage-list';

// Engineers raise their own spare-part indents here; writes land in the SAME
// pfms_indent_generation table Purchase-FMS-Supabase's own Create-Indent page writes to
// (tagged source_system: 'EDS', scoped to this engineer's own createdBy — see
// api/create-indent.js). The PFMS tables are RLS-locked, so all pfms_* reads/writes go
// through that service-role proxy, same as Material-Testing.

async function apiRequest(url, options) {
  const res = await fetch(url, options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

function SearchableSelect({ value, onChange, options, placeholder, disabled }) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState(value || '');
  const containerRef = React.useRef(null);

  useEffect(() => { setSearch(value || ''); }, [value]);

  useEffect(() => {
    function handleClickOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) setIsOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredOptions = useMemo(() => {
    const term = search.toLowerCase().trim();
    if (!term) return options;
    return options.filter((opt) => opt.toLowerCase().includes(term));
  }, [options, search]);

  return (
    <div ref={containerRef} className="relative w-full">
      <input
        type="text"
        placeholder={placeholder}
        disabled={disabled}
        className="block w-full text-xs bg-slate-50 border border-slate-200 rounded-lg p-2 text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all h-9 disabled:opacity-50"
        value={search}
        onChange={(e) => { setSearch(e.target.value); setIsOpen(true); }}
        onFocus={() => setIsOpen(true)}
      />
      {isOpen && filteredOptions.length > 0 && (
        <div className="absolute z-50 w-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg max-h-40 overflow-y-auto">
          {filteredOptions.map((opt) => (
            <button
              key={opt}
              type="button"
              className="w-full text-left px-3 py-1.5 text-xs hover:bg-slate-50 transition-colors focus:bg-slate-50 focus:outline-none block text-slate-700"
              onClick={() => { onChange(opt); setSearch(opt); setIsOpen(false); }}
            >
              {opt}
            </button>
          ))}
        </div>
      )}
      {isOpen && filteredOptions.length === 0 && (
        <div className="absolute z-50 w-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg px-3 py-2 text-xs text-slate-500">
          No matching item. Ask an admin to add it under Master first.
        </div>
      )}
    </div>
  );
}

const emptyItem = { category: '', itemName: '', itemCode: '', quantity: '', uom: '' };

const STAGE_TONES = {
  'Indent Raised': 'info',
  'Approved - In Procurement': 'warning',
  Rejected: 'danger',
  Completed: 'success',
};

export default function CreateIndent() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const engineerName = user?.name || '';
  const isAdmin = user?.role === 'ADMIN';

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search, 350);
  const [stageFilter, setStageFilter] = useState('');

  const [createOpen, setCreateOpen] = useState(false);

  // Admins track every EDS-sourced indent across all engineers; engineers only see their own
  // (see api/create-indent.js listRows). Only Engineers can raise a new indent. One unified
  // list (no Pending/History split) — the Stage dropdown narrows it by current_stage instead.
  const listParams = isAdmin
    ? { action: 'list', search: debouncedSearch, stage: stageFilter, scope: 'all' }
    : { action: 'list', search: debouncedSearch, stage: stageFilter, engineerName };
  const listQ = useQuery({
    queryKey: ['ci', 'list', debouncedSearch, stageFilter, isAdmin ? 'all' : engineerName],
    queryFn: () => apiRequest(`/api/create-indent?${new URLSearchParams(listParams)}`),
    enabled: isAdmin || !!engineerName,
    placeholderData: keepPreviousData,
  });
  const dropdownsQ = useQuery({
    queryKey: ['ci', 'dropdowns'],
    queryFn: () => apiRequest('/api/create-indent?action=dropdowns'),
    enabled: createOpen,
    staleTime: 5 * 60_000,
  });

  const rows = listQ.data?.rows ?? [];
  const stageOptions = listQ.data?.stageOptions ?? [];

  const reload = useCallback(() => queryClient.invalidateQueries({ queryKey: ['ci'] }), [queryClient]);

  const chips = [
    ...(debouncedSearch ? [{ key: 'search', label: `Search: ${debouncedSearch}`, onRemove: () => setSearch('') }] : []),
    ...(stageFilter ? [{ key: 'stage', label: `Stage: ${stageFilter}`, onRemove: () => setStageFilter('') }] : []),
  ];
  const hasValue = (v) => v && v !== '-';

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-nowrap items-center gap-2">
        <FilterSearch value={search} onChange={setSearch} placeholder="Search indent, item, category..." className="min-w-0 flex-1" />
        <select
          aria-label="Filter by stage"
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className={`${filterControlClass} !w-auto min-w-[140px] max-w-[220px] shrink-0`}
        >
          <option value="">All Stages</option>
          {stageOptions.map((s) => (<option key={s} value={s}>{s}</option>))}
        </select>
        <button
          type="button"
          onClick={() => {
            if (isAdmin) {
              toast('Admins are restricted to viewing/tracking — only Engineers can raise an indent.', { icon: 'ℹ️' });
              return;
            }
            setCreateOpen(true);
          }}
          aria-disabled={isAdmin}
          title={isAdmin ? 'Admins cannot raise indents' : undefined}
          className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
            isAdmin
              ? 'bg-secondary text-muted-foreground cursor-not-allowed'
              : 'bg-primary text-primary-foreground hover:bg-primary/90'
          }`}
        >
          <Plus size={14} aria-hidden="true" />
          Raise Indent
        </button>
      </div>
      <FilterChips chips={chips} onClearAll={() => { setSearch(''); setStageFilter(''); }} />

      <div className="min-h-0 flex-1">
        <DataTable
          ariaLabel="Indents"
          headers={[
            'Indent No.',
            ...(isAdmin ? ['Created By'] : []),
            'Category', 'Item', 'Qty', 'Warehouse', 'Lead Time', 'Stage', 'Attachment',
          ]}
          data={rows}
          loading={listQ.isPending}
          error={listQ.error ? listQ.error.message || 'Failed to load' : null}
          onRetry={reload}
          emptyTitle={chips.length ? 'No indents match these filters' : 'No indents raised yet'}
          showFooter={false}
          renderCard={(r) => (
            <div key={r.id} className="space-y-2 rounded-lg border bg-card p-3 text-xs shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-foreground">{r.data.indentNumber}</p>
                <StatusBadge tone={STAGE_TONES[r.data.currentStage] || 'neutral'}>{r.data.currentStage || r.data.status}</StatusBadge>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-t pt-2">
                {isAdmin && <div className="col-span-2"><dt className="text-muted-foreground">Created By</dt><dd className="font-semibold">{r.data.createdBy}</dd></div>}
                <div className="col-span-2"><dt className="text-muted-foreground">Item</dt><dd className="font-semibold">{r.data.itemName}</dd></div>
                <div><dt className="text-muted-foreground">Qty</dt><dd>{r.data.quantity} {r.data.uom}</dd></div>
                <div><dt className="text-muted-foreground">Warehouse</dt><dd>{r.data.warehouseLocation || 'N/A'}</dd></div>
              </dl>
            </div>
          )}
          renderRow={(r) => (
            <tr key={r.id}>
              <td className="px-3.5 py-2 text-xs font-semibold text-foreground whitespace-nowrap align-middle">{r.data.indentNumber}</td>
              {isAdmin && <td className="px-3.5 py-2 text-xs text-foreground whitespace-nowrap align-middle">{r.data.createdBy}</td>}
              <td className="px-3.5 py-2 text-xs text-foreground align-middle">{r.data.category}</td>
              <td className="px-3.5 py-2 text-xs text-foreground align-middle"><div className="max-w-[260px] truncate" title={r.data.itemName}>{r.data.itemName}</div></td>
              <td className="px-3.5 py-2 text-xs text-foreground align-middle">{r.data.quantity} {r.data.uom}</td>
              <td className="px-3.5 py-2 text-xs text-foreground align-middle">{r.data.warehouseLocation || '-'}</td>
              <td className="px-3.5 py-2 text-xs text-foreground align-middle">{r.data.leadTime || '-'}</td>
              <td className="px-3.5 py-2 align-middle"><StatusBadge tone={STAGE_TONES[r.data.currentStage] || 'neutral'}>{r.data.currentStage || r.data.status}</StatusBadge></td>
              <td className="px-3.5 py-2 text-xs align-middle">
                {hasValue(r.data.attachment) ? (
                  <a href={r.data.attachment} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary underline">
                    <FileText size={12} aria-hidden="true" /> View
                  </a>
                ) : '-'}
              </td>
            </tr>
          )}
        />
      </div>

      {createOpen && (
        <CreateIndentModal
          isOpen
          onClose={() => setCreateOpen(false)}
          createdBy={engineerName}
          warehouses={dropdownsQ.data?.warehouses || []}
          uoms={dropdownsQ.data?.uoms || []}
          dropdownData={dropdownsQ.data?.dropdownData || []}
          onSaved={() => { reload(); setCreateOpen(false); }}
        />
      )}
    </div>
  );
}

function CreateIndentModal({ isOpen, onClose, createdBy, warehouses, uoms, dropdownData, onSaved }) {
  const [warehouseLocation, setWarehouseLocation] = useState('');
  const [leadTime, setLeadTime] = useState('');
  const [attachmentFile, setAttachmentFile] = useState(null);
  const [items, setItems] = useState([{ ...emptyItem }]);
  const [submitting, setSubmitting] = useState(false);

  const categoryOptions = useMemo(
    () => [...new Set(dropdownData.map((d) => d.category))].filter(Boolean),
    [dropdownData]
  );
  const itemsByCategory = (category) =>
    Array.from(new Map(dropdownData.filter((d) => d.category === category).map((d) => [d.itemName, d])).values());

  const updateItem = (index, field, value) => {
    setItems((prev) => prev.map((item, i) => {
      if (i !== index) return item;
      if (field === 'category') return { ...item, category: value, itemName: '', itemCode: '' };
      if (field === 'itemName') {
        const match = dropdownData.find((d) => d.category === item.category && d.itemName === value);
        return { ...item, itemName: value, itemCode: match?.itemCode || '' };
      }
      return { ...item, [field]: value };
    }));
  };

  const addItemRow = () => setItems((prev) => [...prev, { ...emptyItem }]);
  const removeItemRow = (index) => setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));

  const isFormValid = useMemo(() => (
    !!warehouseLocation && !!leadTime &&
    items.every((item) => item.category && item.itemName && item.quantity && item.uom)
  ), [warehouseLocation, leadTime, items]);

  const uploadAttachment = async (file) => {
    const { bucket, path, token, publicUrl } = await apiRequest('/api/create-indent?action=upload-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: 'IND', fileName: file.name }),
    });
    const { error } = await pfmsSupabase.storage.from(bucket).uploadToSignedUrl(path, token, file);
    if (error) throw error;
    return publicUrl;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isFormValid) return;
    setSubmitting(true);
    try {
      let attachmentUrl = '';
      if (attachmentFile) attachmentUrl = await uploadAttachment(attachmentFile);

      await apiRequest('/api/create-indent?action=insertIndent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          createdBy,
          warehouseLocation,
          leadTime: parseInt(leadTime, 10) || null,
          attachment: attachmentUrl,
          items: items.map((item) => ({
            category: item.category,
            itemName: item.itemName,
            itemCode: item.itemCode,
            quantity: parseFloat(item.quantity) || 0,
            uom: item.uom,
          })),
        }),
      });

      toast.success('Indent raised successfully!');
      onSaved();
    } catch (err) {
      console.error(err);
      toast.error(err.message || 'Failed to raise indent');
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls = 'block w-full text-xs bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all';
  const labelCls = 'text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1 block';

  return (
    <ModalWrapper isOpen={isOpen} onClose={onClose} title="Raise New Indent" maxWidth="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Created By</label>
            <input type="text" value={createdBy} readOnly className={`${inputCls} bg-slate-100 font-semibold`} />
          </div>
          <div>
            <label className={labelCls}>Warehouse *</label>
            <select value={warehouseLocation} onChange={(e) => setWarehouseLocation(e.target.value)} required className={inputCls}>
              <option value="">Select warehouse</option>
              {warehouses.map((w) => (<option key={w} value={w}>{w}</option>))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Lead Time (Days) *</label>
            <input type="number" min="1" placeholder="e.g. 7" value={leadTime} onChange={(e) => setLeadTime(e.target.value)} required className={inputCls} />
          </div>
        </div>

        <div>
          <label className={labelCls}>Attachment (Optional)</label>
          <input
            id="indent-attachment"
            type="file"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) setAttachmentFile(f); }}
            className="hidden"
          />
          <label
            htmlFor="indent-attachment"
            className="flex items-center justify-center w-full p-4 border-2 border-dashed border-indigo-200 bg-indigo-50/10 hover:bg-indigo-50/20 hover:border-indigo-400 transition-all rounded-xl cursor-pointer"
          >
            <div className="flex items-center gap-2 text-indigo-700">
              <Upload size={15} aria-hidden="true" />
              <span className="text-xs font-semibold">{attachmentFile ? attachmentFile.name : 'Click to upload document'}</span>
            </div>
          </label>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className={labelCls}>Items *</label>
            <button type="button" onClick={addItemRow} className="text-xs font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg transition-colors border border-indigo-100">
              <Plus size={13} /> Add Item
            </button>
          </div>

          <div className="space-y-3 max-h-[320px] overflow-y-auto pr-1">
            {items.map((item, idx) => (
              <div key={idx} className="border border-indigo-100 bg-indigo-50/15 rounded-xl p-3 space-y-2 relative">
                {items.length > 1 && (
                  <button type="button" onClick={() => removeItemRow(idx)} className="absolute top-2 right-2 text-slate-400 hover:text-rose-500">
                    <X size={14} />
                  </button>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className={labelCls}>Category</label>
                    <SearchableSelect
                      options={categoryOptions}
                      value={item.category}
                      onChange={(val) => updateItem(idx, 'category', val)}
                      placeholder="Select category"
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Item Name</label>
                    <SearchableSelect
                      options={item.category ? itemsByCategory(item.category).map((i) => i.itemName) : []}
                      value={item.itemName}
                      onChange={(val) => updateItem(idx, 'itemName', val)}
                      placeholder={item.category ? 'Select item' : 'Select category first'}
                      disabled={!item.category}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Quantity</label>
                    <input type="number" min="1" placeholder="e.g. 5" value={item.quantity} onChange={(e) => updateItem(idx, 'quantity', e.target.value)} required className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>UOM</label>
                    <select value={item.uom} onChange={(e) => updateItem(idx, 'uom', e.target.value)} required className={inputCls}>
                      <option value="">Select unit</option>
                      {uoms.map((u) => (<option key={u} value={u}>{u}</option>))}
                    </select>
                  </div>
                </div>
                {item.itemCode && <p className="text-[10px] font-mono text-slate-500">Item Code: {item.itemCode}</p>}
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
          <button type="button" onClick={onClose} className="px-5 py-2.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-all">Cancel</button>
          <button type="submit" disabled={submitting || !isFormValid} className="px-6 py-2.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl transition-all shadow-sm flex items-center gap-2">
            {submitting ? (<><Loader2 className="h-4 w-4 animate-spin" /> Raising...</>) : `Raise Indent (${items.length} item${items.length !== 1 ? 's' : ''})`}
          </button>
        </div>
      </form>
    </ModalWrapper>
  );
}
