import { supabase } from "@/lib/supabase";

// Kept for existing imports: returns the same shared browser client.
export function createClient() {
  return supabase;
}
