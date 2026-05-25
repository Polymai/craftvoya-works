import { signInWithEmail, signUpForInvite } from "../auth/authService.js";
import { navigate } from "../lib/router.js";
import { claimWorkspaceInvite, getWorkspaceInvite } from "../api/workspaces.js";
import { clearPendingInvite, getSessionState, refreshSessionContext, setPendingInvite } from "../state/session.js";
import { button, escapeHtml, getFormData, loadingState, setBusy, setupState, toast } from "../ui/components.js";

function inviteToken(route = {}) {
  return route.params?.token || route.params?.id || "";
}

function inviteShell(body) {
  return `<main class="auth-page">
    <section class="auth-panel">
      <a class="brand-wordmark" href="#/" aria-label="Craftvoya Works home">
        <span class="brand-wordmark__craft">Craftvoya</span>
        <span class="brand-wordmark__works">Works</span>
      </a>
      <div>
        <h1>Join a contractor workspace.</h1>
        <p>Accept your invitation, then collaborate on projects, offers, contracts, files, and customer communication.</p>
      </div>
    </section>
    <section class="auth-card" id="invite-card">${body}</section>
  </main>`;
}

export function renderInvite() {
  return inviteShell(loadingState("Loading invitation..."));
}

function renderInvalidInvite(message = "This invitation could not be opened.") {
  return setupState("Invite unavailable", message, `<a class="button button--secondary" href="#/">Back to Craftvoya</a>`);
}

function renderSignedInInvite(invite) {
  const state = getSessionState();
  return `<div>
    <h2>Accept invite</h2>
    <p>${escapeHtml(invite.workspace_name || "A workspace")} invited ${escapeHtml(invite.email || state.user?.email || "you")} as ${escapeHtml(invite.role || "member")}.</p>
  </div>
  <form id="invite-accept-form" class="form-grid">
    <div class="field"><label for="invite-full-name">Full name</label><input id="invite-full-name" name="fullName" autocomplete="name" value="${escapeHtml(state.profile?.full_name || state.user?.user_metadata?.full_name || "")}"></div>
    <div id="invite-message"></div>
    ${button("Accept Invite", { type: "submit", wide: true, icon: "plus" })}
  </form>`;
}

function renderSignedOutInvite(invite) {
  const email = invite.email || "";
  return `<div>
    <h2>${escapeHtml(invite.workspace_name || "A workspace")} invited you</h2>
    <p>Use the invited email address to sign in or create an account, then Craftvoya will add you to the team.</p>
  </div>
  <div class="inline-alert" data-tone="success">Invited email: ${escapeHtml(email || "not set")}</div>
  <form id="invite-login-form" class="form-grid">
    <h3>Sign in</h3>
    <div class="field"><label for="invite-login-email">Email</label><input id="invite-login-email" type="email" name="email" autocomplete="email" value="${escapeHtml(email)}" required></div>
    <div class="field"><label for="invite-login-password">Password</label><input id="invite-login-password" type="password" name="password" autocomplete="current-password" required></div>
    <div id="invite-login-message"></div>
    ${button("Sign In And Accept", { type: "submit", wide: true })}
  </form>
  <form id="invite-signup-form" class="form-grid">
    <h3>Create account</h3>
    <div class="field"><label for="invite-signup-name">Full name</label><input id="invite-signup-name" name="fullName" autocomplete="name" required></div>
    <div class="field"><label for="invite-signup-email">Email</label><input id="invite-signup-email" type="email" name="email" autocomplete="email" value="${escapeHtml(email)}" required></div>
    <div class="field"><label for="invite-signup-password">Password</label><input id="invite-signup-password" type="password" name="password" autocomplete="new-password" minlength="8" required></div>
    <div id="invite-signup-message"></div>
    ${button("Create Account And Accept", { type: "submit", wide: true, icon: "plus" })}
  </form>
  <p class="trust-note">Sign-in is handled securely by Supabase. If you have used another service from the same provider, the same account may work here.</p>`;
}

async function acceptInvite(token, fullName = "") {
  await claimWorkspaceInvite(token, fullName);
  clearPendingInvite();
  await refreshSessionContext();
  toast("Invite accepted.");
  navigate("/app/dashboard");
}

function bindSignedIn(token) {
  const form = document.getElementById("invite-accept-form");
  const message = document.getElementById("invite-message");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = form.querySelector("button[type='submit']");
    setBusy(submitter, true, "Accepting...");
    try {
      const values = getFormData(form);
      await acceptInvite(token, values.fullName);
    } catch (error) {
      message.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

function bindSignedOut(token) {
  const loginForm = document.getElementById("invite-login-form");
  const signupForm = document.getElementById("invite-signup-form");
  loginForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = loginForm.querySelector("button[type='submit']");
    const message = document.getElementById("invite-login-message");
    setBusy(submitter, true, "Signing in...");
    try {
      const values = getFormData(loginForm);
      setPendingInvite({ token, fullName: "" });
      await signInWithEmail(values.email, values.password);
      await acceptInvite(token);
    } catch (error) {
      message.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
  signupForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = signupForm.querySelector("button[type='submit']");
    const message = document.getElementById("invite-signup-message");
    setBusy(submitter, true, "Creating...");
    try {
      const values = getFormData(signupForm);
      setPendingInvite({ token, fullName: values.fullName || "" });
      const data = await signUpForInvite({ ...values, inviteToken: token });
      if (data.session) await acceptInvite(token, values.fullName);
      else message.innerHTML = `<div class="inline-alert" data-tone="success">Check your email to finish account setup. The invite will continue after sign-in.</div>`;
    } catch (error) {
      message.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

export async function mountInvite(route = {}) {
  const token = inviteToken(route);
  const card = document.getElementById("invite-card");
  if (!token) {
    card.innerHTML = renderInvalidInvite("The invite link is missing its token.");
    return;
  }
  setPendingInvite({ token, fullName: "" });
  try {
    const invite = await getWorkspaceInvite(token);
    if (!invite?.valid) {
      clearPendingInvite();
      card.innerHTML = renderInvalidInvite(invite?.message || "This invitation is no longer valid.");
      return;
    }
    if (getSessionState().user) {
      card.innerHTML = renderSignedInInvite(invite);
      bindSignedIn(token);
    } else {
      card.innerHTML = renderSignedOutInvite(invite);
      bindSignedOut(token);
    }
  } catch (error) {
    card.innerHTML = renderInvalidInvite(error.message);
  }
}
