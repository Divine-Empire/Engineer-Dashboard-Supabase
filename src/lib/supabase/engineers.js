import { supabase } from "./client";

/**
 * Engineer names from public.engineer_list (logins whose role is Engineer and who can log in),
 * sorted, trimmed and de-duplicated. The single source for every engineer dropdown.
 */
export async function fetchEngineerNames() {
  const { data, error } = await supabase
    .from("engineer_list")
    .select("engineer_name")
    .order("engineer_name");
  if (error) throw error;
  return [...new Set((data || []).map((r) => String(r.engineer_name || "").trim()).filter(Boolean))];
}
