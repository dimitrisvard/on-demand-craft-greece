// The browser's supabase-js client. URL and anon key come from data-url.ts: the page's own origin on the
// same-origin data plane (VITE_DATA_SAME_ORIGIN builds on micronshub hosts and the preview host), otherwise
// VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY as before. No client options: supabase-js keeps its defaults.
import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { dataAnonKey, dataBaseUrl } from './data-url';

// Both throw 'Missing Supabase environment variables…' when the build env lacks a value they need.
const SUPABASE_URL = dataBaseUrl();
const SUPABASE_PUBLISHABLE_KEY = dataAnonKey();

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
