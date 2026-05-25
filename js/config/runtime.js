const supabaseConfig = window.__POLYMAI_SUPABASE_CONFIG__ || {};
const stripeConfig = window.__POLYMAI_STRIPE_CONFIG__ || {};
const googleConfig = window.__POLYMAI_GOOGLE_CONFIG__ || {};

export const APP_CONFIG = Object.freeze({
  appId: supabaseConfig.appId || "app676",
  appName: "Craftvoya Works",
  schema: "app676_craftvoya",
  storageBucket: "app676_craftvoya_private",
  storagePrefix: supabaseConfig.appStoragePrefix || "polymai:app676:",
  authStorageKey: supabaseConfig.authStorageKey || "polymai:app676:auth",
  supabase: supabaseConfig,
  stripe: stripeConfig,
  google: googleConfig,
  functionsBaseUrl: supabaseConfig.functionsBaseUrl || stripeConfig.functionsBaseUrl || "",
  edgeFunctions: Object.freeze({
    checkout: "app676-craftvoya-works-create-checkout-session",
    billingPortal: "app676-craftvoya-works-create-billing-portal",
    ai: "app676-craftvoya-works-run-ai-job",
    email: "app676-craftvoya-works-send-email",
  }),
});

export function getSiteUrl() {
  const configured = String(APP_CONFIG.supabase.siteUrl || "").trim();
  if (configured) return configured.replace(/\/#.*$/, "");
  const path = window.location.pathname.endsWith("/")
    ? window.location.pathname
    : window.location.pathname.replace(/\/[^/]*$/, "/");
  return `${window.location.origin}${path}`;
}

export function getEmailRedirectTo() {
  return getSiteUrl();
}

export function edgeFunctionUrl(functionName) {
  const base = APP_CONFIG.functionsBaseUrl.replace(/\/$/, "");
  return `${base}/${functionName}`;
}

export function appStorageKey(name) {
  return `${APP_CONFIG.storagePrefix}${name}`;
}
