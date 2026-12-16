import { createClient } from "npm:@supabase/supabase-js@2.120.0";

// Service-role client: bypasses row-level security, so every query must filter by user_id itself.
export const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
