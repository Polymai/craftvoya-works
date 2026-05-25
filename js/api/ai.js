import { APP_CONFIG } from "../config/runtime.js";
import { callEdgeFunction, requireSupabase } from "../lib/supabaseClient.js";
import { getSessionState } from "../state/session.js";
import { assertPlanAllowance } from "./plans.js";

function requireWorkspace() {
  const { workspace, user } = getSessionState();
  if (!workspace || !user) throw new Error("Complete workspace access before running AI actions.");
  return { workspace, user };
}

export async function runAiAction({ action, prompt, context = {}, leadId = null, projectId = null, customerId = null }) {
  const { workspace, user } = requireWorkspace();
  const supabase = requireSupabase();
  await assertPlanAllowance("ai_actions", "AI actions this month");
  const { data: job, error: jobError } = await supabase
    .from("ai_jobs")
    .insert({
      workspace_id: workspace.id,
      lead_id: leadId,
      project_id: projectId,
      customer_id: customerId,
      action,
      prompt,
      input_payload: context,
      status: "queued",
      created_by: user.id,
    })
    .select("*")
    .single();
  if (jobError) throw jobError;

  try {
    const result = await callEdgeFunction(APP_CONFIG.edgeFunctions.ai, {
      jobId: job.id,
      action,
      prompt,
      context,
    });
    return result;
  } catch (error) {
    await supabase
      .from("ai_jobs")
      .update({
        status: "setup_required",
        error_message: error.message,
      })
      .eq("id", job.id);
    throw error;
  }
}

export async function listAiJobs(limit = 8) {
  const { workspace } = requireWorkspace();
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("ai_jobs")
    .select("*")
    .eq("workspace_id", workspace.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}
