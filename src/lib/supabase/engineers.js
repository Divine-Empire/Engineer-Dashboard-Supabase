import { supabase } from "./client";

/**
 * Engineer names from the engineer master (public.sss_engineer_contacts),
 * sorted, trimmed and de-duplicated. Replaces the retired sss_dropdown
 * category `engineer_assign_name`.
 */
export async function fetchEngineerNames() {
  const { data, error } = await supabase
    .from("sss_engineer_contacts")
    .select("engineer_name")
    .order("engineer_name");
  if (error) throw error;
  return [...new Set((data || []).map((r) => String(r.engineer_name || "").trim()).filter(Boolean))];
}
