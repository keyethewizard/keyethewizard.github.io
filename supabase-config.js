"use strict";

window.SITE_SUPABASE_URL = "https://mgdcdhphrilfdbqvjisd.supabase.co";
window.SITE_SUPABASE_ANON_KEY = "sb_publishable_wRllmR4S67RHVX7-KBOQ9A_9os4v-Cn";

window.supabaseClient =
  window.supabase && window.supabase.createClient
    ? window.supabase.createClient(window.SITE_SUPABASE_URL, window.SITE_SUPABASE_ANON_KEY)
    : null;
