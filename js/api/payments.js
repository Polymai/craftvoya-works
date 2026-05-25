import { APP_CONFIG, getSiteUrl } from "../config/runtime.js";
import { callEdgeFunction, requireSupabase } from "../lib/supabaseClient.js";
import { getSessionState } from "../state/session.js";
import { recordProjectActivity } from "./projects.js";

export const PAYMENT_STATUSES = ["Draft", "Sent", "Partly paid", "Paid", "Overdue", "Canceled"];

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

function assertProjectId(value) {
  const projectId = textValue(value);
  if (!projectId) throw new Error("Choose a project before creating a payment request.");
  return projectId;
}

async function requireProject(projectId) {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("projects")
    .select("id, customer_id")
    .eq("workspace_id", workspaceId())
    .eq("id", assertProjectId(projectId))
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Choose a valid project before creating a payment request.");
  return data;
}

export async function listPayments() {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("payments")
    .select("*, projects(name), customers(name)")
    .eq("workspace_id", workspaceId())
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function createPayment(values) {
  const supabase = requireSupabase();
  const project = await requireProject(values.project_id);
  const amountCents = toCents(values.amount);
  if (!textValue(values.title)) throw new Error("Add a payment title before creating the request.");
  if (amountCents <= 0) throw new Error("Add an amount above 0 before creating the payment request.");
  const { data, error } = await supabase
    .from("payments")
    .insert({
      workspace_id: workspaceId(),
      project_id: project.id,
      customer_id: project.customer_id || values.customer_id || null,
      offer_id: values.offer_id || null,
      invoice_number: values.invoice_number || `CW-${Date.now()}`,
      title: values.title,
      amount_cents: amountCents,
      currency: values.currency || "SEK",
      status: values.status || "Draft",
      payment_method: values.payment_method || "Bank transfer",
      notes: values.notes || "",
      due_date: values.due_date || null,
      created_by: userId(),
    })
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.project_id, {
    title: "Payment request created",
    body: `${data.title} for ${data.currency || "SEK"} ${Math.round((data.amount_cents || 0) / 100).toLocaleString("en-US")}.`,
    status: "Payment",
    visible_to_customer: data.status !== "Draft",
  });
  return data;
}

export async function updatePaymentStatus(paymentId, status) {
  if (!PAYMENT_STATUSES.includes(status)) throw new Error("Payment status is not valid.");
  const supabase = requireSupabase();
  const paidAt = status === "Paid" ? new Date().toISOString() : null;
  const { data, error } = await supabase
    .from("payments")
    .update({
      status,
      paid_at: paidAt,
      updated_at: new Date().toISOString(),
    })
    .eq("id", paymentId)
    .eq("workspace_id", workspaceId())
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.project_id, {
    title: status === "Paid" ? "Payment marked paid" : "Payment status updated",
    body: `${data.title} is now ${status}.`,
    status: "Payment",
    visible_to_customer: status !== "Draft",
  });
  return data;
}

export async function openBillingPortal() {
  const returnUrl = `${getSiteUrl()}#/app/settings?billing=returned`;
  return callEdgeFunction(APP_CONFIG.edgeFunctions.billingPortal, { returnUrl });
}
