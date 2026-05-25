import { completeAppSignup, getPendingSignup } from "../state/session.js";
import { signInWithEmail, signUpWithEmail, sendMagicLink, sendPasswordReset } from "../auth/authService.js";
import { button, escapeHtml, getFormData, setBusy } from "../ui/components.js";
import { navigate } from "../lib/router.js";

const modeCopy = {
  login: ["Welcome back", "Sign in to continue managing projects, offers, portals, and payments."],
  signup: ["Create your workspace", "Start with company details, then Craftvoya creates your app-local workspace after secure auth."],
  magic: ["Send a magic link", "Use a one-time email link for an existing Craftvoya account."],
  recover: ["Reset your password", "We will send password recovery instructions to your email."],
};

function authForm(mode) {
  if (mode === "signup") {
    return `<form id="auth-form" class="form-grid">
      <div class="form-grid form-grid--2">
        <div class="field"><label for="fullName">Full name</label><input id="fullName" name="fullName" autocomplete="name" required></div>
        <div class="field"><label for="trade">Trade</label><input id="trade" name="trade" placeholder="Renovation, electrical, painting"></div>
      </div>
      <div class="field"><label for="companyName">Company name</label><input id="companyName" name="companyName" required></div>
      <div class="field"><label for="email">Email</label><input id="email" type="email" name="email" autocomplete="email" required></div>
      <div class="field"><label for="password">Password</label><input id="password" type="password" name="password" autocomplete="new-password" minlength="8" required></div>
      <div id="auth-message"></div>
      ${button("Start Free", { type: "submit", wide: true, icon: "plus" })}
    </form>`;
  }
  if (mode === "magic" || mode === "recover") {
    return `<form id="auth-form" class="form-grid">
      <div class="field"><label for="email">Email</label><input id="email" type="email" name="email" autocomplete="email" required></div>
      <div id="auth-message"></div>
      ${button(mode === "magic" ? "Send Magic Link" : "Send Reset Link", { type: "submit", wide: true })}
    </form>`;
  }
  return `<form id="auth-form" class="form-grid">
    <div class="field"><label for="email">Email</label><input id="email" type="email" name="email" autocomplete="email" required></div>
    <div class="field"><label for="password">Password</label><input id="password" type="password" name="password" autocomplete="current-password" required></div>
    <div id="auth-message"></div>
    ${button("Sign In", { type: "submit", wide: true })}
  </form>`;
}

export function renderAuth(mode = "login") {
  const safeMode = modeCopy[mode] ? mode : "login";
  const [title, copy] = modeCopy[safeMode];
  return `<main class="auth-page">
    <section class="auth-panel">
      <a class="brand-wordmark" href="#/" aria-label="Craftvoya Works home">
        <span class="brand-wordmark__craft">Craftvoya</span>
        <span class="brand-wordmark__works">Works</span>
      </a>
      <div>
        <h1>Modern operations for contractor teams.</h1>
        <p>Bring project intake, signed work, customer portals, documents, payments, and AI actions into one mobile-first workspace.</p>
      </div>
    </section>
    <section class="auth-card">
      <div>
        <h2>${escapeHtml(title)}</h2>
        <p>${escapeHtml(copy)}</p>
      </div>
      ${authForm(safeMode)}
      <p class="trust-note">Use your Craftvoya email account, password reset, or magic link to access the workspace.</p>
      <div class="filter-row">
        <a href="#/auth?mode=login">Sign in</a>
        <a href="#/auth?mode=signup">Create account</a>
        <a href="#/auth?mode=magic">Magic link</a>
        <a href="#/auth?mode=recover">Forgot password</a>
      </div>
    </section>
  </main>`;
}

export function mountAuth(mode = "login") {
  const message = document.getElementById("auth-message");
  const form = document.getElementById("auth-form");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = form.querySelector("button[type='submit']");
    setBusy(submitter, true);
    message.innerHTML = "";
    try {
      const values = getFormData(form);
      if (mode === "signup") {
        const data = await signUpWithEmail(values);
        if (data.session) navigate("/app/dashboard");
        else message.innerHTML = `<div class="inline-alert" data-tone="success">Check your email to finish sign-up.</div>`;
      } else if (mode === "magic") {
        await sendMagicLink(values.email);
        message.innerHTML = `<div class="inline-alert" data-tone="success">Magic link sent.</div>`;
      } else if (mode === "recover") {
        await sendPasswordReset(values.email);
        message.innerHTML = `<div class="inline-alert" data-tone="success">Password reset email sent.</div>`;
      } else {
        await signInWithEmail(values.email, values.password);
        navigate("/app/dashboard");
      }
    } catch (error) {
      message.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });

}

export function renderCompleteSignup() {
  const pending = getPendingSignup() || {};
  return `<main class="profile-gate">
    <section class="profile-gate__panel">
      <div class="brand-wordmark"><span class="brand-wordmark__craft">Craftvoya</span><span class="brand-wordmark__works">Works</span></div>
      <h1>Finish your Craftvoya workspace</h1>
      <p>Secure auth is active. Create the app-local company workspace before opening project data.</p>
      <form id="complete-signup-form" class="form-grid">
        <div class="field"><label for="fullName">Full name</label><input id="fullName" name="fullName" value="${escapeHtml(pending.fullName || "")}" required></div>
        <div class="field"><label for="companyName">Company name</label><input id="companyName" name="companyName" value="${escapeHtml(pending.companyName || "")}" required></div>
        <div class="field"><label for="trade">Trade</label><input id="trade" name="trade" value="${escapeHtml(pending.trade || "")}"></div>
        <div id="complete-message"></div>
        ${button("Create Workspace", { type: "submit", wide: true })}
      </form>
    </section>
  </main>`;
}

export function mountCompleteSignup() {
  const form = document.getElementById("complete-signup-form");
  const message = document.getElementById("complete-message");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = form.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      const values = getFormData(form);
      await completeAppSignup({ ...values, workspaceName: values.companyName });
      navigate("/app/dashboard");
    } catch (error) {
      message.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}
