import { requireSupabase } from "../lib/supabaseClient.js";
import { getSessionState } from "../state/session.js";
import { recordProjectActivity } from "./projects.js";
import { notifyCustomerMessage } from "./email.js";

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
  if (!projectId) throw new Error("Choose a project before sending a message.");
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
  if (!data) throw new Error("Choose a valid project before sending a message.");
  return data;
}

export async function listMessages(projectId = "") {
  const supabase = requireSupabase();
  let query = supabase
    .from("messages")
    .select("*, projects(name), customers(name)")
    .eq("workspace_id", workspaceId())
    .order("created_at", { ascending: false });
  if (projectId) query = query.eq("project_id", projectId);
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function createMessage(values) {
  const supabase = requireSupabase();
  const project = await requireProject(values.project_id);
  if (!textValue(values.body)) throw new Error("Add a message before sending.");
  const { data, error } = await supabase
    .from("messages")
    .insert({
      workspace_id: workspaceId(),
      project_id: project.id,
      customer_id: project.customer_id || values.customer_id || null,
      sender_user_id: userId(),
      sender_role: values.sender_role || "team",
      body: values.body,
      attachment_file_id: values.attachment_file_id || null,
      visibility: values.visibility || "Customer",
    })
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.project_id, {
    title: data.visibility === "Team" ? "Internal note added" : "Message sent",
    body: data.visibility === "Team" ? "A team-only project note was added." : "A customer-visible project message was sent.",
    status: "Message",
    visible_to_customer: data.visibility !== "Team",
  });
  if (data.visibility !== "Team") {
    try {
      const email = await notifyCustomerMessage(data.id);
      return { ...data, email_sent: Boolean(email.sent), email_error: "" };
    } catch (emailError) {
      return { ...data, email_sent: false, email_error: emailError?.message || "Email could not be sent." };
    }
  }
  return { ...data, email_sent: false, email_error: "", email_skipped: true };
}
