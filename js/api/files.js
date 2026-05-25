import { APP_CONFIG } from "../config/runtime.js";
import { requireSupabase } from "../lib/supabaseClient.js";
import { getSessionState } from "../state/session.js";
import { recordProjectActivity } from "./projects.js";

function workspaceId() {
  const id = getSessionState().workspace?.id;
  if (!id) throw new Error("Workspace access is required.");
  return id;
}

function userId() {
  return getSessionState().user?.id || null;
}

function textValue(value) {
  return String(value ?? "").trim();
}

function assertProjectId(value) {
  const projectId = textValue(value);
  if (!projectId) throw new Error("Choose a project before uploading a file.");
  return projectId;
}

function assertUploadFile(file) {
  if (!file || typeof file.name !== "string") throw new Error("Choose a file before uploading.");
  return file;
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
  if (!data) throw new Error("Choose a valid project before uploading a file.");
  return data;
}

export async function listFiles(projectId = "") {
  const supabase = requireSupabase();
  let query = supabase
    .from("files")
    .select("*, projects(name), customers(name)")
    .eq("workspace_id", workspaceId())
    .order("created_at", { ascending: false });
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function uploadWorkspaceFile(file, values = {}) {
  const supabase = requireSupabase();
  const uploadFile = assertUploadFile(file);
  const project = await requireProject(values.project_id);
  const ws = workspaceId();
  const safeName = uploadFile.name.replace(/[^a-z0-9._-]+/gi, "-").toLowerCase();
  const path = `${ws}/${project.id}/${crypto.randomUUID()}-${safeName}`;
  const upload = await supabase.storage.from(APP_CONFIG.storageBucket).upload(path, uploadFile, {
    cacheControl: "3600",
    upsert: false,
  });
  if (upload.error) throw upload.error;
  const { data, error } = await supabase
    .from("files")
    .insert({
      workspace_id: ws,
      project_id: project.id,
      customer_id: project.customer_id || values.customer_id || null,
      storage_bucket: APP_CONFIG.storageBucket,
      storage_path: path,
      file_name: uploadFile.name,
      file_type: uploadFile.type || "application/octet-stream",
      file_size: Number.isFinite(uploadFile.size) ? uploadFile.size : 0,
      category: values.category || "Project",
      visibility: values.visibility || "Team",
      notes: values.notes || "",
      uploaded_by: userId(),
    })
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.project_id, {
    title: "File uploaded",
    body: `${data.file_name} was added to ${data.category || "project files"}.`,
    status: "File",
    visible_to_customer: data.visibility === "Customer",
  });
  return data;
}

export async function getSignedFileUrl(fileRecord) {
  const supabase = requireSupabase();
  const { data, error } = await supabase.storage
    .from(fileRecord.storage_bucket || APP_CONFIG.storageBucket)
    .createSignedUrl(fileRecord.storage_path, 60 * 10);
  if (error) throw error;
  return data.signedUrl;
}
