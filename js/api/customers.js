import { requireSupabase } from "../lib/supabaseClient.js";
import { getSessionState } from "../state/session.js";
import { assertPlanAllowance } from "./plans.js";

function workspaceId() {
  const id = getSessionState().workspace?.id;
  if (!id) throw new Error("Workspace access is required.");
  return id;
}

export async function listCustomers() {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("workspace_id", workspaceId())
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function createCustomer(values) {
  const supabase = requireSupabase();
  await assertPlanAllowance("customers", "customers");
  const { data, error } = await supabase
    .from("customers")
    .insert({
      workspace_id: workspaceId(),
      name: values.name,
      email: values.email || null,
      phone: values.phone || null,
      address: values.address || null,
      notes: values.notes || "",
      status: values.status || "Active",
      tags: values.tags ? String(values.tags).split(",").map((tag) => tag.trim()).filter(Boolean) : [],
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function updateCustomer(id, values) {
  const supabase = requireSupabase();
  const patch = { ...values, updated_at: new Date().toISOString() };
  if (typeof patch.tags === "string") patch.tags = patch.tags.split(",").map((tag) => tag.trim()).filter(Boolean);
  const { data, error } = await supabase
    .from("customers")
    .update(patch)
    .eq("workspace_id", workspaceId())
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function deleteCustomer(id) {
  const supabase = requireSupabase();
  const { error } = await supabase
    .from("customers")
    .delete()
    .eq("workspace_id", workspaceId())
    .eq("id", id);
  if (error) throw error;
}

export async function getCustomerProfile(customerId) {
  const supabase = requireSupabase();
  const ws = workspaceId();
  const [customerResult, projectsResult, paymentsResult, filesResult] = await Promise.all([
    supabase.from("customers").select("*").eq("workspace_id", ws).eq("id", customerId).single(),
    supabase.from("projects").select("*").eq("workspace_id", ws).eq("customer_id", customerId).order("created_at", { ascending: false }),
    supabase.from("payments").select("*").eq("workspace_id", ws).eq("customer_id", customerId).order("created_at", { ascending: false }),
    supabase.from("files").select("*").eq("workspace_id", ws).eq("customer_id", customerId).order("created_at", { ascending: false }),
  ]);
  for (const result of [customerResult, projectsResult, paymentsResult, filesResult]) {
    if (result.error) throw result.error;
  }
  return {
    customer: customerResult.data,
    projects: projectsResult.data || [],
    payments: paymentsResult.data || [],
    files: filesResult.data || [],
  };
}
