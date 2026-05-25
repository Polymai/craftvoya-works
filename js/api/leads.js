import { requireSupabase } from "../lib/supabaseClient.js";
import { getSessionState } from "../state/session.js";
import { runAiAction } from "./ai.js";

export const LEAD_STATUSES = ["New", "Converted", "Lost"];

const LEAD_STATUS_MAP = {
  new: "New",
  intake: "New",
  contacted: "New",
  "quote sent": "New",
  agreement: "Converted",
  approved: "Converted",
  converted: "Converted",
  rejected: "Lost",
  lost: "Lost",
};

export function normalizeLeadStatus(status = "New") {
  const key = String(status || "New").trim().toLowerCase();
  return LEAD_STATUS_MAP[key] || "New";
}

function workspaceId() {
  const id = getSessionState().workspace?.id;
  if (!id) throw new Error("Workspace access is required.");
  return id;
}

function userId() {
  return getSessionState().user?.id || null;
}

function toCents(value) {
  const text = String(value ?? "").trim();
  if (!text) return 0;
  const compact = text.replace(/\s/g, "").replace(/[^\d.,-]/g, "");
  const comma = compact.lastIndexOf(",");
  const dot = compact.lastIndexOf(".");
  const separator = comma > dot ? "," : dot >= 0 ? "." : "";
  let normalized = compact;
  if (separator) {
    const other = separator === "," ? "." : ",";
    const fraction = compact.slice(compact.lastIndexOf(separator) + 1);
    normalized = fraction.length === 3
      ? compact.replaceAll(separator, "").replaceAll(other, "")
      : compact.replaceAll(other, "").replace(separator, ".");
  }
  const amount = Number(normalized);
  return Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100)) : 0;
}

function textValue(value) {
  return String(value ?? "").trim();
}

function humanList(items = []) {
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

export function leadReadinessIssues(lead = {}, options = {}) {
  const issues = [];
  const customer = lead.customers || {};
  if (!textValue(lead.name)) issues.push("project name");
  if (!textValue(lead.email || customer.email) && !textValue(lead.phone || customer.phone)) issues.push("customer email or phone");
  if (options.requireEmail && !textValue(lead.email || customer.email)) issues.push("customer email");
  if (!textValue(lead.address || customer.address)) issues.push("site address");
  if (!textValue(lead.description)) issues.push("work scope");
  if (options.requireCustomer && !lead.customer_id && !customer.id) issues.push("customer record");
  return issues;
}

function assertLeadReady(values = {}) {
  const issues = leadReadinessIssues(values);
  if (issues.length) {
    throw new Error(`Add ${humanList(issues)} before saving this project intake.`);
  }
}

function normalizeLeadFields(values = {}) {
  const patch = { ...values };
  for (const key of ["customer_id", "phone", "email", "address"]) {
    if (key in patch && (patch[key] === "" || patch[key] === undefined || patch[key] === "undefined")) patch[key] = null;
  }
  if ("status" in patch) patch.status = normalizeLeadStatus(patch.status);
  return patch;
}

async function withCustomerDefaults(values = {}) {
  const next = { ...values };
  if (!next.customer_id || (next.email && next.phone && next.address)) return next;
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("workspace_id", workspaceId())
    .eq("id", next.customer_id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return next;
  next.customers = data;
  next.email = next.email || data.email || "";
  next.phone = next.phone || data.phone || "";
  next.address = next.address || data.address || "";
  return next;
}

export async function listLeads() {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("leads")
    .select("*, customers(*)")
    .eq("workspace_id", workspaceId())
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []).map((lead) => ({ ...lead, status: normalizeLeadStatus(lead.status) }));
}

export async function createLead(values) {
  const supabase = requireSupabase();
  const readyValues = await withCustomerDefaults(values);
  assertLeadReady(readyValues);
  const { data, error } = await supabase
    .from("leads")
    .insert({
      workspace_id: workspaceId(),
      customer_id: readyValues.customer_id || null,
      name: readyValues.name,
      phone: readyValues.phone || null,
      email: readyValues.email || null,
      address: readyValues.address || null,
      description: readyValues.description || "",
      budget_cents: toCents(readyValues.budget),
      status: normalizeLeadStatus(readyValues.status),
      source: readyValues.source || "Website",
      created_by: userId(),
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function updateLead(id, values) {
  const supabase = requireSupabase();
  const shouldValidate = ["name", "phone", "email", "address", "description"].some((key) => key in values);
  const readyValues = shouldValidate ? await withCustomerDefaults(values) : values;
  if (shouldValidate) assertLeadReady(readyValues);
  const patch = { ...normalizeLeadFields(readyValues), updated_at: new Date().toISOString() };
  delete patch.customers;
  if ("budget" in patch) {
    patch.budget_cents = toCents(patch.budget);
    delete patch.budget;
  }
  const { data, error } = await supabase
    .from("leads")
    .update(patch)
    .eq("id", id)
    .eq("workspace_id", workspaceId())
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function deleteLead(id) {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from("leads")
    .delete()
    .eq("id", id)
    .eq("workspace_id", workspaceId());
  if (error) throw error;
}

function listValue(value) {
  if (Array.isArray(value)) return value.map(textValue).filter(Boolean);
  const text = textValue(value);
  return text ? text.split(/\n|;|\|/).map(textValue).filter(Boolean) : [];
}

function budgetValue(value) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.round(value));
  const text = textValue(value).toLowerCase();
  const amount = Number(text.replace(/[^\d]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return "";
  return /(^|\d)\s*k\b|tusen/.test(text) && amount < 1000 ? amount * 1000 : amount;
}

function normalizeLeadDraft(output = {}) {
  const name = textValue(output.name || output.customer_name || output.project_name || output.title || "New project intake");
  const status = normalizeLeadStatus(output.status);
  return {
    name,
    phone: textValue(output.phone),
    email: textValue(output.email),
    address: textValue(output.address),
    description: textValue(output.description || output.scope || output.summary),
    budget: budgetValue(output.budget || output.budget_sek || output.amount),
    status,
    source: textValue(output.source || "AI intake"),
    missing_info: listValue(output.missing_info || output.questions),
    next_action: listValue(output.next_action || output.next_steps),
  };
}

export async function draftLeadFromIntake(intake) {
  const sourceText = textValue(intake);
  if (!sourceText) throw new Error("Add project intake notes before running AI.");
  const result = await runAiAction({
    action: "create_lead_draft",
    prompt: "Extract a contractor project intake from this incoming customer message, email, SMS, or call note.",
    context: { intake: sourceText },
  });
  return {
    ...result,
    draft: normalizeLeadDraft(result.output || {}),
  };
}
