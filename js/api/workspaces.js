import { appRpc, requireSupabase } from "../lib/supabaseClient.js";
import { assertPlanAllowance } from "./plans.js";
import { getSiteUrl } from "../config/runtime.js";
import { sendTeamInviteEmail } from "./email.js";

function toCents(value, fallback = 0) {
  const source = value === undefined || value === null || value === "" ? fallback : value;
  const compact = String(source).trim().replace(/\s/g, "").replace(/[^\d.,-]/g, "");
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
  return Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100)) : Math.max(0, Math.round(Number(fallback || 0) * 100));
}

export async function fetchWorkspaceContext() {
  const supabase = requireSupabase();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const user = userData.user;
  if (!user) return { user: null, profile: null, workspace: null, member: null };

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile) return { user, profile: null, workspace: null, member: null };

  const { data: members, error: memberError } = await supabase
    .from("workspace_members")
    .select("*, workspaces(*)")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .limit(1);
  if (memberError) throw memberError;

  const member = members?.[0] || null;
  return {
    user,
    profile,
    member,
    workspace: member?.workspaces || null,
  };
}

export async function createWorkspaceFromSignup(input) {
  const payload = {
    p_workspace_name: input.workspaceName || input.companyName || "Craftvoya Workspace",
    p_company_name: input.companyName || input.workspaceName || "Craftvoya Workspace",
    p_trade: input.trade || "Renovation",
    p_full_name: input.fullName || "",
    p_role: "admin",
  };
  const { data, error } = await appRpc("create_workspace", payload);
  if (error) throw error;
  return data;
}

export async function inviteTeamMember({ workspaceId, email, role }) {
  const supabase = requireSupabase();
  await assertPlanAllowance("team_members", "team seats");
  const token = crypto.randomUUID();
  const inviteUrl = `${getSiteUrl()}#/invite/${encodeURIComponent(token)}`;
  const { data, error } = await supabase
    .from("workspace_invites")
    .insert({
      workspace_id: workspaceId,
      email,
      role,
      token,
      status: "pending",
      expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString(),
    })
    .select("*")
    .single();
  if (error) throw error;
  try {
    await sendTeamInviteEmail(data.id, inviteUrl);
    return { ...data, invite_url: inviteUrl, email_sent: true, email_error: "" };
  } catch (emailError) {
    return {
      ...data,
      invite_url: inviteUrl,
      email_sent: false,
      email_error: emailError?.message || "Email could not be sent.",
    };
  }
}

export async function getWorkspaceInvite(token) {
  const { data, error } = await appRpc("get_workspace_invite", { p_token: token });
  if (error) throw error;
  return data;
}

export async function claimWorkspaceInvite(token, fullName = "") {
  const { data, error } = await appRpc("claim_workspace_invite", {
    p_token: token,
    p_full_name: fullName || "",
  });
  if (error) throw error;
  return data;
}

export async function updateWorkspaceSettings(workspaceId, values) {
  const supabase = requireSupabase();
  const defaultVatRate = Number(values.default_vat_rate || 25);
  const { data, error } = await supabase
    .from("settings")
    .upsert({
      workspace_id: workspaceId,
      company_name: values.company_name,
      brand_color: values.brand_color,
      invoice_prefix: values.invoice_prefix,
      organization_number: values.organization_number || "",
      vat_number: values.vat_number || "",
      company_address: values.company_address || "",
      billing_email: values.billing_email || "",
      phone: values.phone || "",
      website: values.website || "",
      f_tax_registered: values.f_tax_registered === "true",
      default_vat_rate: Number.isFinite(defaultVatRate) ? Math.max(0, Math.min(100, Math.round(defaultVatRate))) : 25,
      default_labor_rate_cents: toCents(values.default_labor_rate, 650),
      payment_terms: values.payment_terms || "14 days",
      payment_instructions: values.payment_instructions || "",
      bankgiro: values.bankgiro || "",
      iban: values.iban || "",
      swish_number: values.swish_number || "",
      integrations: values.integrations || {},
      updated_at: new Date().toISOString(),
    }, { onConflict: "workspace_id" })
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

export async function getWorkspaceSettings(workspaceId) {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("settings")
    .select("*")
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function updateWorkspaceMeet(workspaceId, values) {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("workspaces")
    .update({
      active_meet_url: values.active_meet_url || null,
      active_meet_event_id: values.active_meet_event_id || null,
    })
    .eq("id", workspaceId)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}
