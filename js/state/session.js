import { fetchWorkspaceContext, createWorkspaceFromSignup } from "../api/workspaces.js";
import { requireSupabase } from "../lib/supabaseClient.js";
import { localStore } from "../lib/localStore.js";

const pendingSignupKey = "pending-signup";
const pendingInviteKey = "pending-invite";

const state = {
  ready: false,
  loading: true,
  session: null,
  user: null,
  profile: null,
  workspace: null,
  member: null,
  role: "guest",
  error: "",
};

const listeners = new Set();

function publish() {
  listeners.forEach((listener) => listener(getSessionState()));
}

function setState(next) {
  Object.assign(state, next);
  publish();
}

export function getSessionState() {
  return { ...state };
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPendingSignup() {
  return localStore.get(pendingSignupKey);
}

export function setPendingSignup(value) {
  localStore.set(pendingSignupKey, value, 1000 * 60 * 60 * 3);
}

export function clearPendingSignup() {
  localStore.remove(pendingSignupKey);
}

export function getPendingInvite() {
  return localStore.get(pendingInviteKey);
}

export function setPendingInvite(value) {
  localStore.set(pendingInviteKey, value, 1000 * 60 * 60 * 24 * 14);
}

export function clearPendingInvite() {
  localStore.remove(pendingInviteKey);
}

export function hasWorkspaceAccess() {
  return Boolean(state.user && state.workspace && state.member);
}

async function maybeCompletePendingSignup() {
  const pending = getPendingSignup();
  if (!pending) return;
  const context = await fetchWorkspaceContext();
  if (!context.profile || !context.workspace) {
    await createWorkspaceFromSignup(pending);
  }
  clearPendingSignup();
}

export async function refreshSessionContext() {
  const supabase = requireSupabase();
  setState({ loading: true, error: "" });
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    const session = data.session || null;
    if (!session) {
      setState({
        ready: true,
        loading: false,
        session: null,
        user: null,
        profile: null,
        workspace: null,
        member: null,
        role: "guest",
      });
      return;
    }
    await maybeCompletePendingSignup();
    const context = await fetchWorkspaceContext();
    setState({
      ready: true,
      loading: false,
      session,
      user: session.user,
      profile: context.profile,
      workspace: context.workspace,
      member: context.member,
      role: context.member?.role || context.profile?.role || "customer",
      error: "",
    });
  } catch (error) {
    setState({ ready: true, loading: false, error: error.message || "Could not load this workspace." });
  }
}

export async function completeAppSignup(input) {
  await createWorkspaceFromSignup(input);
  clearPendingSignup();
  await refreshSessionContext();
}

export async function initSession() {
  const supabase = requireSupabase();
  supabase.auth.onAuthStateChange(() => {
    refreshSessionContext();
  });
  await refreshSessionContext();
}

export async function signOutSession() {
  const supabase = requireSupabase();
  await supabase.auth.signOut();
  clearPendingSignup();
  clearPendingInvite();
  await refreshSessionContext();
}
