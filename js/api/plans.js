import { APP_CONFIG, getSiteUrl } from "../config/runtime.js";
import { callEdgeFunction, requireSupabase } from "../lib/supabaseClient.js";
import { getSessionState } from "../state/session.js";

export const PLAN_FEATURES = [
  ["projects", "Active projects"],
  ["customers", "Customers"],
  ["team_members", "Team seats"],
  ["ai_actions", "AI actions/month"],
];

export const FALLBACK_PLANS = [
  {
    plan_key: "free",
    name: "Free",
    amount_cents: 0,
    currency: "SEK",
    interval: "month",
    limits: { projects: 2, customers: 10, team_members: 1, ai_actions: 10 },
  },
  {
    plan_key: "pro",
    name: "Pro",
    amount_cents: 29000,
    currency: "SEK",
    interval: "month",
    limits: { projects: 25, customers: 250, team_members: 3, ai_actions: 200 },
  },
  {
    plan_key: "team",
    name: "Team",
    amount_cents: 79000,
    currency: "SEK",
    interval: "month",
    limits: { projects: 100, customers: 1000, team_members: 10, ai_actions: 1000 },
  },
];

function workspaceId() {
  const id = getSessionState().workspace?.id;
  if (!id) throw new Error("Workspace access is required.");
  return id;
}

function userId() {
  const id = getSessionState().user?.id;
  if (!id) throw new Error("Sign in before managing plans.");
  return id;
}

function fallbackFor(planKey) {
  return FALLBACK_PLANS.find((plan) => plan.plan_key === planKey) || FALLBACK_PLANS[0];
}

export function normalizePlan(plan) {
  const fallback = fallbackFor(plan?.plan_key);
  return {
    ...fallback,
    ...plan,
    limits: {
      ...fallback.limits,
      ...(plan?.limits || {}),
    },
  };
}

export function formatPlanPrice(plan) {
  const amount = Number(plan.amount_cents || 0) / 100;
  if (!amount) return "0";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: plan.currency || "SEK",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatPlanLimit(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "Unlimited";
  return new Intl.NumberFormat("en-US").format(number);
}

function currentMonthStart() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
}

async function countRows(table, buildQuery = (query) => query) {
  const supabase = requireSupabase();
  let query = supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId());
  query = buildQuery(query);
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
}

export async function listPlans() {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("plans")
    .select("*")
    .eq("active", true)
    .order("amount_cents", { ascending: true });
  if (error || !data?.length) return FALLBACK_PLANS.map(normalizePlan);
  return data.map(normalizePlan);
}

export async function getCurrentEntitlement() {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("user_entitlements")
    .select("*")
    .eq("workspace_id", workspaceId())
    .eq("user_id", userId())
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function getPlanUsage() {
  const [projects, customers, teamMembers, aiActions] = await Promise.all([
    countRows("projects", (query) => query.not("status", "in", "(Archived,Waiting)")),
    countRows("customers"),
    countRows("workspace_members", (query) => query.eq("status", "active")),
    countRows("ai_jobs", (query) => query.gte("created_at", currentMonthStart())),
  ]);
  return {
    projects,
    customers,
    team_members: teamMembers,
    ai_actions: aiActions,
  };
}

export async function getBillingSnapshot() {
  const [plans, entitlement, usage] = await Promise.all([
    listPlans(),
    getCurrentEntitlement().catch(() => null),
    getPlanUsage(),
  ]);
  const workspacePlan = getSessionState().workspace?.plan_key || "free";
  const entitlementActive = ["active", "trialing"].includes(entitlement?.status || "");
  const planKey = entitlementActive ? entitlement.plan_key : workspacePlan;
  const currentPlan = plans.find((plan) => plan.plan_key === planKey) || normalizePlan(fallbackFor(planKey));
  return {
    plans,
    entitlement,
    planKey,
    currentPlan,
    usage,
  };
}

export async function assertPlanAllowance(featureKey, label = featureKey) {
  const snapshot = await getBillingSnapshot();
  const limit = Number(snapshot.currentPlan.limits?.[featureKey]);
  if (!Number.isFinite(limit)) return snapshot;
  const used = Number(snapshot.usage?.[featureKey] || 0);
  if (used >= limit) {
    throw new Error(`${snapshot.currentPlan.name} includes ${formatPlanLimit(limit)} ${label}. Upgrade in Settings > Billing to add more.`);
  }
  return snapshot;
}

export async function startPlanCheckout(planKey) {
  const workspace = getSessionState().workspace;
  if (!workspace) throw new Error("Workspace access is required.");
  if (planKey === "free") throw new Error("Free is already available.");
  return callEdgeFunction(APP_CONFIG.edgeFunctions.checkout, {
    action: "plan",
    planKey,
    workspaceId: workspace.id,
    successUrl: `${getSiteUrl()}#/app/settings?billing=plan&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${getSiteUrl()}#/app/settings?billing=canceled`,
  });
}

export async function reconcilePlanCheckout(sessionId) {
  return callEdgeFunction(APP_CONFIG.edgeFunctions.checkout, {
    action: "reconcile",
    sessionId,
  });
}
