import { createClient } from "@supabase/supabase-js";

// Public values (the same ones the ForgeOS web app ships). Env vars override them.
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string) || "https://vlemfxzahhvrkegdorpp.supabase.co";
export const SUPABASE_ANON = (import.meta.env.VITE_SUPABASE_ANON_KEY as string) || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZsZW1meHphaGh2cmtlZ2RvcnBwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODczNzIwMTYsImV4cCI6MjEwMjk0ODAxNn0.rZ5xLMUE7UH-DFZUqC6UmRG75cV5uGAbG9a2ZM0xdiA";

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});
