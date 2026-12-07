-- One engineer list for every dropdown in SSS / EDS / Service-Inbound.
-- An engineer = a login holding role 'engineer' (in any system) with can_login = true.
-- Changing a user's role or disabling the login changes this list immediately.
-- Only name + WhatsApp number are exposed (bank details stay in sss_engineer_contacts, locked).
CREATE OR REPLACE VIEW public.engineer_list AS
SELECT coalesce(nullif(btrim(c.engineer_name), ''), btrim(l.full_name)) AS engineer_name,
       coalesce(c.phone_number, l.whatsapp_number)                       AS phone_number
  FROM public.login l
  LEFT JOIN public.sss_engineer_contacts c ON c.login_id = l.id
 WHERE coalesce(nullif(btrim(c.engineer_name), ''), btrim(l.full_name)) IS NOT NULL
   AND EXISTS (SELECT 1 FROM public.user_access ua
                WHERE ua.login_id = l.id AND ua.role = 'engineer' AND ua.can_login);

GRANT SELECT ON public.engineer_list TO anon, authenticated, service_role;

-- The old Master > Dropdowns "Engineer Assign Name" list is retired.
DELETE FROM public.sss_dropdown WHERE category = 'engineer_assign_name';
