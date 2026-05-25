import { getEmailRedirectTo } from "../config/runtime.js";
import { requireSupabase } from "../lib/supabaseClient.js";
import { refreshSessionContext, setPendingSignup } from "../state/session.js";

function mapAuthError(error) {
  const message = String(error?.message || error || "");
  if (/already|registered|exists/i.test(message)) {
    return "This email may already work for sign-in. Sign in instead, or reset your password.";
  }
  if (/invalid login|credentials/i.test(message)) {
    return "Those sign-in details did not match. Check the email and password.";
  }
  return message || "The auth request could not be completed.";
}

export async function signInWithEmail(email, password) {
  const supabase = requireSupabase();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(mapAuthError(error));
  await refreshSessionContext();
}

export async function signUpWithEmail({ email, password, fullName, companyName, trade }) {
  const supabase = requireSupabase();
  setPendingSignup({
    fullName,
    companyName,
    workspaceName: companyName,
    trade,
  });
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: getEmailRedirectTo(),
      data: {
        full_name: fullName,
        company_name: companyName,
        app_id: "app676",
      },
    },
  });
  if (error) throw new Error(mapAuthError(error));
  if (data.session) await refreshSessionContext();
  return data;
}

export async function signUpForInvite({ email, password, fullName, inviteToken }) {
  const supabase = requireSupabase();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: getEmailRedirectTo(),
      data: {
        full_name: fullName,
        app_id: "app676",
        invite_token: inviteToken,
      },
    },
  });
  if (error) throw new Error(mapAuthError(error));
  if (data.session) await refreshSessionContext();
  return data;
}

export async function sendMagicLink(email) {
  const supabase = requireSupabase();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: getEmailRedirectTo(),
    },
  });
  if (error) throw new Error(mapAuthError(error));
}

export async function sendPasswordReset(email) {
  const supabase = requireSupabase();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: getEmailRedirectTo(),
  });
  if (error) throw new Error(mapAuthError(error));
}
