import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { APP_CONFIG, edgeFunctionUrl } from "../config/runtime.js";

const config = APP_CONFIG.supabase;

export const hasSupabaseConfig = Boolean(config.url && config.anonKey);

export const supabase = hasSupabaseConfig
  ? createClient(config.url, config.anonKey, {
      db: { schema: APP_CONFIG.schema },
      auth: {
        storageKey: APP_CONFIG.authStorageKey,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireSupabase() {
  if (!supabase) {
    throw new Error("Runtime configuration is not available yet.");
  }
  return supabase;
}

export async function appRpc(name, args = {}) {
  const client = requireSupabase();
  return client.rpc(name, args);
}

export async function getAccessToken() {
  const client = requireSupabase();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session?.access_token || "";
}

export async function callEdgeFunction(functionName, payload = {}, options = {}) {
  const token = await getAccessToken();
  const response = await fetch(edgeFunctionUrl(functionName), {
    method: options.method || "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: token ? `Bearer ${token}` : "",
      apikey: config.anonKey || "",
    },
    body: options.method === "GET" ? undefined : JSON.stringify(payload),
  });
  let body = null;
  const text = await response.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { message: text };
    }
  }
  if (!response.ok) {
    const message = body?.error || body?.message || `Request failed with ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.details = body;
    throw error;
  }
  return body || {};
}
