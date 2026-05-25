import { APP_CONFIG } from "../config/runtime.js";
import { appRpc, requireSupabase } from "../lib/supabaseClient.js";
import { getSessionState } from "../state/session.js";
import { assertPlanAllowance } from "./plans.js";

export const PROJECT_STATUSES = ["Planning", "Active", "Waiting", "Completed", "Archived"];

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

function normalizeNullableFields(values) {
  const patch = { ...values };
  for (const key of ["customer_id", "lead_id", "start_date", "end_date", "address"]) {
    if (key in patch && (patch[key] === "" || patch[key] === undefined || patch[key] === "undefined")) patch[key] = null;
  }
  return patch;
}

function textValue(value) {
  return String(value ?? "").trim();
}

function humanList(items = []) {
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function projectBudgetCents(values = {}) {
  if ("budget_cents" in values) return Number(values.budget_cents || 0);
  return toCents(values.budget);
}

function projectRequiredIssues(values = {}) {
  const issues = [];
  if (!textValue(values.name)) issues.push("project name");
  if (!textValue(values.customer_id)) issues.push("customer");
  if (!textValue(values.address)) issues.push("site address");
  if (!textValue(values.description)) issues.push("work scope");
  if (projectBudgetCents(values) <= 0) issues.push("agreed budget or contract amount");
  return issues;
}

function assertProjectReady(values = {}) {
  const issues = projectRequiredIssues(values);
  if (issues.length) throw new Error(`Add ${humanList(issues)} before creating this project.`);
}

function assertProjectId(id) {
  const value = String(id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error("Select a valid project before saving.");
  }
  return value;
}

function assertRecordId(id, label) {
  const value = String(id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`Select a valid ${label} before saving.`);
  }
  return value;
}

function assertCustomerId(id) {
  const value = String(id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error("Choose a customer before saving this project.");
  }
  return value;
}

function assertPortalUploadProject(project = {}) {
  if (!isProjectId(project.id) || !isProjectId(project.workspace_id)) {
    throw new Error("Portal project details are missing. Reload the portal and try again.");
  }
  return project;
}

function assertPortalAccessCode(accessCode) {
  const code = String(accessCode || "").trim();
  if (!/^[a-z0-9_-]{4,80}$/i.test(code)) {
    throw new Error("Portal code is invalid.");
  }
  return code;
}

function safeUploadName(name) {
  const safe = String(name || "customer-file")
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return safe || "customer-file";
}

function assertPortalFile(file) {
  if (!file || typeof file.name !== "string") throw new Error("Choose a file before uploading.");
  if (!file.size) throw new Error("The selected file is empty.");
  if (file.size > 50 * 1024 * 1024) throw new Error("Files must be 50 MB or smaller.");
  const allowed = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "application/pdf", "text/plain"]);
  if (!allowed.has(file.type)) {
    throw new Error("Upload an image, PDF, MP4 video, or plain text file.");
  }
  return file;
}

function isProjectId(id) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ""));
}

function fieldLabel(key) {
  const labels = {
    customer_id: "customer",
    lead_id: "lead",
    start_date: "start date",
    end_date: "end date",
    budget_cents: "budget",
    ai_summary: "AI summary",
  };
  return labels[key] || String(key).replaceAll("_", " ");
}

export async function recordProjectActivity(projectId, values = {}) {
  if (!isProjectId(projectId)) return null;
  try {
    const supabase = requireSupabase();
    const { data, error } = await supabase
      .from("project_updates")
      .insert({
        workspace_id: workspaceId(),
        project_id: projectId,
        title: values.title || "Project activity",
        body: values.body || "",
        status: values.status || "System",
        visible_to_customer: Boolean(values.visible_to_customer),
        created_by: userId(),
      })
      .select("*")
      .single();
    if (error) {
      console.warn("Project activity could not be recorded", error);
      return null;
    }
    return data;
  } catch (error) {
    console.warn("Project activity could not be recorded", error);
    return null;
  }
}

export async function listProjects() {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("projects")
    .select("*, customers(*), offers(id,status,created_at), contracts(id,status,offer_id,created_at)")
    .eq("workspace_id", workspaceId())
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function createProject(values) {
  const supabase = requireSupabase();
  assertProjectReady(values);
  await assertPlanAllowance("projects", "active projects");
  const customerId = assertCustomerId(values.customer_id);
  const { data, error } = await supabase
    .from("projects")
    .insert({
      workspace_id: workspaceId(),
      customer_id: customerId,
      lead_id: values.lead_id || null,
      name: values.name,
      address: values.address || null,
      status: values.status || "Planning",
      start_date: values.start_date || null,
      end_date: values.end_date || null,
      progress: Math.min(100, Math.max(0, Number(values.progress || 0))),
      budget_cents: toCents(values.budget),
      description: values.description || "",
      portal_access_code: crypto.randomUUID().slice(0, 8),
      portal_enabled: true,
      created_by: userId(),
    })
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.id, {
    title: "Project created",
    body: "The project workspace was created.",
    status: "Project",
  });
  return data;
}

function contractProjectName(contract = {}) {
  const offerTitle = String(contract.offers?.title || "").replace(/^Offer\s*[-:]\s*/i, "").trim();
  const contractTitle = String(contract.title || "").replace(/^Agreement(?: draft)?:\s*/i, "").trim();
  return contract.leads?.name || offerTitle || contractTitle || "Signed project";
}

function contractProjectDescription(contract = {}) {
  return [
    contract.leads?.description,
    contract.offers?.body,
    contract.body,
  ].filter(Boolean)[0] || "";
}

export async function createProjectFromContract(contractInput, values = {}) {
  const supabase = requireSupabase();
  const contractId = assertRecordId(contractInput?.id || contractInput, "contract");
  const { data: contract, error } = await supabase
    .from("contracts")
    .select("*, offers(*), leads(*), customers(*)")
    .eq("workspace_id", workspaceId())
    .eq("id", contractId)
    .single();
  if (error) throw error;
  if (contract.project_id) {
    const { data: existingProject, error: projectError } = await supabase
      .from("projects")
      .select("*")
      .eq("workspace_id", workspaceId())
      .eq("id", contract.project_id)
      .single();
    if (projectError) throw projectError;
    if (contract.status === "Accepted" && existingProject.status === "Waiting") {
      const { data: activatedProject, error: activateError } = await supabase
        .from("projects")
        .update({ status: "Active", updated_at: new Date().toISOString() })
        .eq("workspace_id", workspaceId())
        .eq("id", existingProject.id)
        .select("*")
        .single();
      if (activateError) throw activateError;
      await recordProjectActivity(activatedProject.id, {
        title: "Project started from signed agreement",
        body: contract.title || "The signed agreement was accepted and work can begin.",
        status: "Project",
        visible_to_customer: true,
      });
      return activatedProject;
    }
    return existingProject;
  }
  if (contract.status !== "Accepted") throw new Error("Start the project after the agreement is signed.");
  const leadId = contract.lead_id || contract.offers?.lead_id || null;
  const customerId = assertCustomerId(contract.customer_id || contract.offers?.customer_id || contract.leads?.customer_id);
  const project = await createProject({
    name: values.name || contractProjectName(contract),
    customer_id: customerId,
    lead_id: leadId,
    address: values.address || contract.leads?.address || contract.customers?.address || "",
    budget: values.budget || (contract.offers?.amount_cents ? Math.round(Number(contract.offers.amount_cents) / 100) : ""),
    description: values.description || contractProjectDescription(contract),
    status: values.status || "Planning",
  });
  await supabase
    .from("contracts")
    .update({ project_id: project.id, updated_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId())
    .eq("id", contract.id);
  if (contract.offer_id) {
    await supabase
      .from("offers")
      .update({ project_id: project.id, updated_at: new Date().toISOString() })
      .eq("workspace_id", workspaceId())
      .eq("id", contract.offer_id);
  }
  if (leadId) {
    await supabase
      .from("leads")
      .update({ customer_id: customerId, status: "Converted", updated_at: new Date().toISOString() })
      .eq("workspace_id", workspaceId())
      .eq("id", leadId);
  }
  await recordProjectActivity(project.id, {
    title: "Project started from signed agreement",
    body: contract.title || "The signed agreement was converted into a project workspace.",
    status: "Project",
  });
  return project;
}

export async function updateProject(id, values) {
  const supabase = requireSupabase();
  const projectId = assertProjectId(id);
  const shouldValidate = ["name", "address", "description", "budget"].some((key) => key in values);
  if (shouldValidate) assertProjectReady(values);
  const patch = { ...normalizeNullableFields(values), updated_at: new Date().toISOString() };
  if ("customer_id" in patch) patch.customer_id = assertCustomerId(patch.customer_id);
  if ("budget" in patch) {
    patch.budget_cents = toCents(patch.budget);
    delete patch.budget;
  }
  if ("progress" in patch) {
    const progress = Number(patch.progress || 0);
    patch.progress = Number.isFinite(progress) ? Math.min(100, Math.max(0, progress)) : 0;
  }
  const { data, error } = await supabase
    .from("projects")
    .update(patch)
    .eq("workspace_id", workspaceId())
    .eq("id", projectId)
    .select("*")
    .single();
  if (error) throw error;
  const changedFields = Object.keys(patch).filter((key) => key !== "updated_at");
  await recordProjectActivity(data.id, {
    title: data.status === "Completed" && data.progress === 100 ? "Project completed" : "Project updated",
    body: changedFields.length ? `Updated ${changedFields.map(fieldLabel).join(", ")}.` : "Project details were saved.",
    status: "Project",
  });
  return data;
}

async function removeStorageFiles(files = []) {
  const supabase = requireSupabase();
  const grouped = new Map();
  for (const file of files) {
    const path = String(file?.path || file?.storage_path || "").trim();
    if (!path) continue;
    const bucket = String(file?.bucket || file?.storage_bucket || APP_CONFIG.storageBucket).trim() || APP_CONFIG.storageBucket;
    if (!grouped.has(bucket)) grouped.set(bucket, []);
    grouped.get(bucket).push(path);
  }
  const errors = [];
  let removed = 0;
  for (const [bucket, paths] of grouped.entries()) {
    for (let index = 0; index < paths.length; index += 100) {
      const batch = paths.slice(index, index + 100);
      const { error } = await supabase.storage.from(bucket).remove(batch);
      if (error) {
        errors.push(`${bucket}: ${error.message || "storage cleanup failed"}`);
      } else {
        removed += batch.length;
      }
    }
  }
  return { removed, errors };
}

export async function deleteProjectBundle(projectId) {
  const id = assertProjectId(projectId);
  const { data, error } = await appRpc("delete_project_bundle", { p_project_id: id });
  if (error) throw error;
  const result = data || {};
  const storage = await removeStorageFiles(Array.isArray(result.files) ? result.files : []);
  return { ...result, storage };
}

export async function addProjectUpdate(projectId, values) {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("project_updates")
    .insert({
      workspace_id: workspaceId(),
      project_id: projectId,
      title: values.title,
      body: values.body || "",
      status: values.status || "Update",
      visible_to_customer: Boolean(values.visible_to_customer),
      created_by: userId(),
    })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function getProjectWorkspace(projectId) {
  const supabase = requireSupabase();
  const ws = workspaceId();
  const [projectResult, updatesResult, tasksResult, eventsResult, filesResult, paymentsResult, messagesResult, offersResult, contractsResult] = await Promise.all([
    supabase.from("projects").select("*, customers(*)").eq("workspace_id", ws).eq("id", projectId).single(),
    supabase.from("project_updates").select("*").eq("workspace_id", ws).eq("project_id", projectId).order("created_at", { ascending: false }),
    supabase.from("tasks").select("*").eq("workspace_id", ws).eq("project_id", projectId).order("due_date", { ascending: true }),
    supabase.from("calendar_events").select("*").eq("workspace_id", ws).eq("project_id", projectId).order("starts_at", { ascending: true }),
    supabase.from("files").select("*").eq("workspace_id", ws).eq("project_id", projectId).order("created_at", { ascending: false }),
    supabase.from("payments").select("*").eq("workspace_id", ws).eq("project_id", projectId).order("created_at", { ascending: false }),
    supabase.from("messages").select("*").eq("workspace_id", ws).eq("project_id", projectId).order("created_at", { ascending: false }),
    supabase.from("offers").select("*").eq("workspace_id", ws).eq("project_id", projectId).order("created_at", { ascending: false }),
    supabase.from("contracts").select("*").eq("workspace_id", ws).eq("project_id", projectId).order("created_at", { ascending: false }),
  ]);
  for (const result of [projectResult, updatesResult, tasksResult, eventsResult, filesResult, paymentsResult, messagesResult, offersResult, contractsResult]) {
    if (result.error) throw result.error;
  }
  return {
    project: projectResult.data,
    updates: updatesResult.data || [],
    tasks: tasksResult.data || [],
    events: eventsResult.data || [],
    files: filesResult.data || [],
    payments: paymentsResult.data || [],
    messages: messagesResult.data || [],
    offers: offersResult.data || [],
    contracts: contractsResult.data || [],
  };
}

export async function getPortalData(accessCode) {
  const { data, error } = await appRpc("get_portal_project", { p_access_code: accessCode });
  if (error) throw error;
  return data;
}

export async function getPortalFileUrl(fileRecord) {
  const path = String(fileRecord?.storage_path || "");
  if (!path) throw new Error("This file is missing a storage path.");
  const supabase = requireSupabase();
  const { data, error } = await supabase.storage
    .from(fileRecord.storage_bucket || APP_CONFIG.storageBucket)
    .createSignedUrl(path, 60 * 10);
  if (error) throw error;
  return data.signedUrl;
}

export async function postPortalMessage(accessCode, body) {
  const { data, error } = await appRpc("create_portal_message", {
    p_access_code: accessCode,
    p_body: body,
  });
  if (error) throw error;
  return data;
}

export async function uploadPortalFile(accessCode, projectInput, fileInput, values = {}) {
  const supabase = requireSupabase();
  const code = assertPortalAccessCode(accessCode);
  const project = assertPortalUploadProject(projectInput);
  const file = assertPortalFile(fileInput);
  const path = `${project.workspace_id}/${project.id}/portal-${code}/${crypto.randomUUID()}-${safeUploadName(file.name)}`;
  const upload = await supabase.storage.from(APP_CONFIG.storageBucket).upload(path, file, {
    cacheControl: "3600",
    contentType: file.type,
    upsert: false,
  });
  if (upload.error) throw upload.error;
  const { data, error } = await appRpc("create_portal_file", {
    p_access_code: code,
    p_storage_path: path,
    p_file_name: file.name,
    p_file_type: file.type,
    p_file_size: file.size,
    p_category: values.category || "Customer upload",
    p_notes: values.notes || "",
  });
  if (error) throw error;
  return data;
}

export async function approvePortalOffer(accessCode, offerId, customerName) {
  const { data, error } = await appRpc("approve_portal_offer", {
    p_access_code: accessCode,
    p_offer_id: offerId,
    p_customer_name: customerName,
  });
  if (error) throw error;
  return data;
}

export async function acceptPortalContract(accessCode, contractId, customerName) {
  const { data, error } = await appRpc("accept_portal_contract", {
    p_access_code: accessCode,
    p_contract_id: contractId,
    p_customer_name: customerName,
  });
  if (error) throw error;
  return data;
}
