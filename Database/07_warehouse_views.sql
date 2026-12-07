-- EDS "Warehouse" stage (admin only): same Pending / History split as the SSS Warehouse page,
-- served as flat server-pageable views (like engg_v_repair_status_*).
--   Pending = warranty_check.warehouse_planned set and no sss_warehouse row yet
--   History = an sss_warehouse row exists (planned still set)
-- Cancelled tickets drop out because zz_guard_cancelled_planned nulls warehouse_planned.
DROP VIEW IF EXISTS public.engg_v_warehouse_pending, public.engg_v_warehouse_history;

-- id = ticket uuid (the paging helper orders by id as a tie-break).
CREATE VIEW public.engg_v_warehouse_pending AS
SELECT DISTINCT ON (t.ticket_id)
  t.uuid AS id,
  t.ticket_id,
  t.uuid AS ticket_uuid,
  wc.warehouse_planned AS planned,
  t.created_at,
  t.created_at AS ticket_created_at,
  t.source_of_enquiry, t.call_type, t.enquiry_receiver_name,
  t.company_name, t.client_name, t.phone_number, t.machine_name, t.cre_name,
  t.engineer_assign,
  NULL::text AS assigned_engineer, NULL::text AS priority, -- so the shared filters work on both tabs
  lower(concat_ws(' ', t.ticket_id, t.client_name, t.company_name, t.phone_number, t.machine_name)) AS search_text
FROM public.sss_warranty_check wc
JOIN public.sss_tickets t ON t.ticket_id = wc.ticket_id
WHERE wc.warehouse_planned IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.sss_warehouse w WHERE w.ticket_id = t.ticket_id)
ORDER BY t.ticket_id, wc.warehouse_planned DESC;

CREATE VIEW public.engg_v_warehouse_history AS
SELECT DISTINCT ON (t.ticket_id)
  t.uuid AS id,
  t.ticket_id,
  t.uuid AS ticket_uuid,
  wc.warehouse_planned AS planned,
  w.created_at,
  t.created_at AS ticket_created_at,
  t.source_of_enquiry, t.call_type, t.enquiry_receiver_name,
  t.company_name, t.client_name, t.phone_number, t.machine_name, t.cre_name,
  t.engineer_assign,
  w.id AS warehouse_id,
  w.assigned_engineer, w.priority, w.date_of_repair, w.remarks,
  w.delay_minutes,
  EXISTS (SELECT 1 FROM public.engg_dsb_repair_status r WHERE r.warehouse_id = w.id) AS locked,
  lower(concat_ws(' ', t.ticket_id, t.client_name, t.company_name, t.phone_number, t.machine_name, w.assigned_engineer, w.remarks)) AS search_text
FROM public.sss_warranty_check wc
JOIN public.sss_tickets t ON t.ticket_id = wc.ticket_id
JOIN public.sss_warehouse w ON w.ticket_id = t.ticket_id
WHERE wc.warehouse_planned IS NOT NULL
ORDER BY t.ticket_id, w.created_at DESC, wc.warehouse_planned DESC;

GRANT SELECT ON public.engg_v_warehouse_pending, public.engg_v_warehouse_history TO anon, authenticated, service_role;

-- App catalog: admin-only EDS page.
INSERT INTO public.app_catalog (system, key, label, kind, grp, sort, parent_id, meta, is_active)
SELECT 'eds', 'warehouse', 'Warehouse', 'page', 'Service', 9, p.id,
       '{"href":"/warehouse","admin_only":true}'::jsonb, true
  FROM public.app_catalog p
 WHERE p.system = 'eds' AND p.key = 'eds' AND p.parent_id IS NULL
   AND NOT EXISTS (SELECT 1 FROM public.app_catalog c WHERE c.system = 'eds' AND c.key = 'warehouse');
