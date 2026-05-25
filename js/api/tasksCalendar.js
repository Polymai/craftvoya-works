import { requireSupabase } from "../lib/supabaseClient.js";
import { getSessionState } from "../state/session.js";
import { recordProjectActivity } from "./projects.js";

export const TASK_STATUSES = ["Open", "In Progress", "Done", "Blocked"];
export const EVENT_TYPES = ["Site visit", "Customer meeting", "Delivery", "Inspection", "Deadline", "Other"];

function workspaceId() {
  const id = getSessionState().workspace?.id;
  if (!id) throw new Error("Workspace access is required.");
  return id;
}

function userId() {
  return getSessionState().user?.id || null;
}

function checklistFromText(value) {
  if (Array.isArray(value)) return value;
  return value
    ? String(value).split("\n").map((item) => ({ label: item.trim(), done: false })).filter((item) => item.label)
    : [];
}

function textValue(value) {
  return String(value ?? "").trim();
}

function assertProjectId(value, label = "task") {
  const projectId = textValue(value);
  if (!projectId) throw new Error(`Choose a project before saving this ${label}.`);
  return projectId;
}

async function requireProject(projectId, label = "task") {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("projects")
    .select("id")
    .eq("workspace_id", workspaceId())
    .eq("id", assertProjectId(projectId, label))
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error(`Choose a valid project before saving this ${label}.`);
  return data;
}

function cleanTaskValues(values = {}) {
  const patch = { ...values };
  if ("project_id" in patch) patch.project_id = assertProjectId(patch.project_id, "task");
  if ("due_date" in patch) patch.due_date = patch.due_date || null;
  if ("responsible_user_id" in patch) patch.responsible_user_id = patch.responsible_user_id || null;
  if ("checklist" in patch) patch.checklist = checklistFromText(patch.checklist);
  return patch;
}

function cleanEventValues(values = {}) {
  const patch = { ...values };
  if ("project_id" in patch) patch.project_id = assertProjectId(patch.project_id, "schedule item");
  if ("ends_at" in patch) patch.ends_at = patch.ends_at || null;
  if ("meet_url" in patch) patch.meet_url = patch.meet_url || null;
  if ("event_type" in patch) patch.event_type = EVENT_TYPES.includes(patch.event_type) ? patch.event_type : "Other";
  return patch;
}

export async function listTasks() {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("tasks")
    .select("*, projects(name)")
    .eq("workspace_id", workspaceId())
    .order("due_date", { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function createTask(values) {
  const supabase = requireSupabase();
  const project = await requireProject(values.project_id, "task");
  if (!textValue(values.title)) throw new Error("Add a task title before creating the task.");
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      workspace_id: workspaceId(),
      project_id: project.id,
      title: values.title,
      checklist: checklistFromText(values.checklist),
      due_date: values.due_date || null,
      responsible_user_id: values.responsible_user_id || null,
      status: values.status || "Open",
      priority: values.priority || "Normal",
      created_by: userId(),
    })
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.project_id, {
    title: "Task created",
    body: data.title,
    status: "Task",
  });
  return data;
}

export async function updateTask(id, values) {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("tasks")
    .update({ ...cleanTaskValues(values), updated_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId())
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.project_id, {
    title: data.status === "Done" ? "Task completed" : "Task updated",
    body: data.title,
    status: "Task",
  });
  return data;
}

export async function listCalendarEvents() {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("calendar_events")
    .select("*, projects(name)")
    .eq("workspace_id", workspaceId())
    .order("starts_at", { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function createCalendarEvent(values) {
  const supabase = requireSupabase();
  const project = await requireProject(values.project_id, "schedule item");
  if (!textValue(values.title)) throw new Error("Add a title before creating the schedule item.");
  const { data, error } = await supabase
    .from("calendar_events")
    .insert({
      workspace_id: workspaceId(),
      project_id: project.id,
      title: values.title,
      starts_at: values.starts_at,
      ends_at: values.ends_at || null,
      event_type: EVENT_TYPES.includes(values.event_type) ? values.event_type : "Other",
      meet_url: values.meet_url || null,
      created_by: userId(),
    })
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.project_id, {
    title: "Schedule item added",
    body: data.title,
    status: "Schedule",
  });
  return data;
}

export async function updateCalendarEvent(id, values) {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("calendar_events")
    .update({ ...cleanEventValues(values), updated_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId())
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.project_id, {
    title: "Schedule item updated",
    body: data.title,
    status: "Schedule",
  });
  return data;
}
