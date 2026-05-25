import { APP_CONFIG } from "../config/runtime.js";
import { localStore } from "../lib/localStore.js";
import { getSessionState, refreshSessionContext } from "../state/session.js";
import { getWorkspaceSettings, inviteTeamMember, updateWorkspaceMeet, updateWorkspaceSettings } from "../api/workspaces.js";
import { getBillingSnapshot, PLAN_FEATURES, formatPlanLimit, formatPlanPrice, reconcilePlanCheckout, startPlanCheckout } from "../api/plans.js";
import { button, escapeHtml, getFormData, hidePageLoader, loadingState, setBusy, setupState, showPageLoader, statusPill, toast } from "../ui/components.js";
import { openBillingPortal } from "../api/payments.js";

const meetStoreKey = "google-meet-session";

function rateFromCents(cents, fallback = 650) {
  const value = Number(cents);
  return Number.isFinite(value) ? Math.round(value / 100) : fallback;
}

export function renderSettings() {
  const state = getSessionState();
  return `<section class="module">
    <header class="module-header">
      <div>
        <h1>Company settings</h1>
      </div>
    </header>
    <div class="segmented settings-tabs" role="tablist" aria-label="Settings sections">
      <button type="button" class="is-active" data-settings-tab="profile">Profile</button>
      <button type="button" data-settings-tab="business">Business</button>
      <button type="button" data-settings-tab="payments">Payments</button>
      <button type="button" data-settings-tab="team">Team</button>
      <button type="button" data-settings-tab="billing">Billing</button>
      <button type="button" data-settings-tab="integrations">Integrations</button>
    </div>

    <form id="settings-form" class="settings-form">
      <section class="settings-panel is-active" data-settings-panel="profile">
        <article class="card"><div class="card__body form-grid">
          <h2>Company profile</h2>
          <div class="field"><label for="settings-company">Company name</label><input id="settings-company" name="company_name" value="${escapeHtml(state.workspace?.name || "")}" required></div>
          <div class="form-grid form-grid--2">
            <div class="field"><label for="settings-color">Brand color</label><input id="settings-color" name="brand_color" value="#3f604c"></div>
            <div class="field"><label for="settings-prefix">Invoice prefix</label><input id="settings-prefix" name="invoice_prefix" value="CW"></div>
          </div>
          <div id="settings-message"></div>
          ${button("Save Profile", { type: "submit", icon: "settings" })}
        </div></article>
      </section>

      <section class="settings-panel" data-settings-panel="business" hidden>
        <article class="card"><div class="card__body form-grid">
          <h2>Business details</h2>
          <div class="form-grid form-grid--2">
            <div class="field"><label for="settings-org-number">Organisation number</label><input id="settings-org-number" name="organization_number" placeholder="556677-8899"></div>
            <div class="field"><label for="settings-vat-number">VAT number</label><input id="settings-vat-number" name="vat_number" placeholder="SE556677889901"></div>
          </div>
          <div class="field"><label for="settings-address">Company address</label><textarea id="settings-address" name="company_address" rows="3" placeholder="Street, postal code, city"></textarea></div>
          <div class="form-grid form-grid--2">
            <div class="field"><label for="settings-billing-email">Billing email</label><input id="settings-billing-email" name="billing_email" type="email" placeholder="invoice@company.se"></div>
            <div class="field"><label for="settings-phone">Phone</label><input id="settings-phone" name="phone" placeholder="+46 ..."></div>
          </div>
          <div class="field"><label for="settings-website">Website</label><input id="settings-website" name="website" placeholder="https://..."></div>
          <div class="form-grid form-grid--2">
            <div class="field"><label for="settings-vat-rate">Default VAT rate (%)</label><input id="settings-vat-rate" name="default_vat_rate" type="number" min="0" max="100" step="1" value="25"></div>
            <div class="field"><label for="settings-labor-rate">Default labor rate / hour</label><input id="settings-labor-rate" name="default_labor_rate" type="text" inputmode="numeric" pattern="[0-9 .,-]*" autocomplete="off" value="650"></div>
          </div>
          <label class="check-row"><input id="settings-f-tax" type="checkbox" name="f_tax_registered" value="true"> F-tax registered</label>
          <div id="settings-business-message"></div>
          ${button("Save Business Details", { type: "submit", icon: "settings" })}
        </div></article>
      </section>

      <section class="settings-panel" data-settings-panel="payments" hidden>
        <article class="card"><div class="card__body form-grid">
          <h3>Customer payment instructions</h3>
          <div class="form-grid form-grid--2">
            <div class="field"><label for="settings-payment-terms">Payment terms</label><input id="settings-payment-terms" name="payment_terms" value="14 days"></div>
            <div class="field"><label for="settings-swish">Swish number</label><input id="settings-swish" name="swish_number" placeholder="123 456 78 90"></div>
          </div>
          <div class="form-grid form-grid--2">
            <div class="field"><label for="settings-bankgiro">Bankgiro</label><input id="settings-bankgiro" name="bankgiro" placeholder="123-4567"></div>
            <div class="field"><label for="settings-iban">IBAN</label><input id="settings-iban" name="iban" placeholder="SE00 0000 0000 0000 0000 0000"></div>
          </div>
          <div class="field"><label for="settings-payment-instructions">Portal payment note</label><textarea id="settings-payment-instructions" name="payment_instructions" rows="3" placeholder="Use invoice number as reference. Contact us before paying if anything is unclear."></textarea></div>
          <div id="settings-payments-message"></div>
          ${button("Save Payment Instructions", { type: "submit", icon: "settings" })}
        </div></article>
      </section>
    </form>

    <section class="settings-panel" data-settings-panel="team" hidden>
      <article class="card"><div class="card__body">
        <h2>Team invite</h2>
        <form id="invite-form" class="form-grid">
          <div class="field"><label for="invite-email">Email</label><input id="invite-email" type="email" name="email" required></div>
          <div class="field"><label for="invite-role">Role</label><select id="invite-role" name="role"><option>worker</option><option>admin</option><option>customer</option></select></div>
          <div id="invite-message"></div>
          ${button("Create Invite", { type: "submit", icon: "plus" })}
        </form>
      </div></article>
    </section>

    <section class="settings-panel" data-settings-panel="billing" hidden>
      <article class="card"><div class="card__body"><h2>Craftvoya package billing</h2><div id="billing-panel">${loadingState("Loading plan and usage...")}</div></div></article>
    </section>

    <section class="settings-panel" data-settings-panel="integrations" hidden>
      <article class="card"><div class="card__body"><h2>Google Meet room</h2><div id="meet-panel">${loadingState("Checking Meet state...")}</div></div></article>
      <article class="card"><div class="card__body">
        <h2>Future integrations</h2>
        <div class="grid grid--4">
          ${["Fortnox", "Visma", "Gmail", "OpenStreetMap", "BankID", "Dropbox"].map((name) => `<article class="record-card"><h3>${name}</h3><p>Ready for setup when credentials and workflow rules are available.</p></article>`).join("")}
        </div>
      </div></article>
    </section>
  </section>`;
}

function setSettingsTab(tab = "profile") {
  const target = document.querySelector(`[data-settings-panel="${tab}"]`) ? tab : "profile";
  document.querySelectorAll("[data-settings-tab]").forEach((buttonElement) => {
    buttonElement.classList.toggle("is-active", buttonElement.dataset.settingsTab === target);
  });
  document.querySelectorAll("[data-settings-panel]").forEach((panel) => {
    const active = panel.dataset.settingsPanel === target;
    panel.hidden = !active;
    panel.classList.toggle("is-active", active);
  });
}

function bindSettingsTabs(initialTab = "profile") {
  document.querySelectorAll("[data-settings-tab]").forEach((buttonElement) => {
    buttonElement.addEventListener("click", () => setSettingsTab(buttonElement.dataset.settingsTab));
  });
  setSettingsTab(initialTab);
}

function renderMeetPanel() {
  const session = localStore.get(meetStoreKey);
  if (session?.meetUrl) {
    return `<div class="grid">
      <div class="inline-alert" data-tone="success">Meet room is online.</div>
      <a class="button button--secondary" href="${escapeHtml(session.meetUrl)}" target="_blank" rel="noreferrer">Open Meet</a>
      ${button("Go Offline", { id: "meet-offline", variant: "danger" })}
    </div>`;
  }
  return `<div class="grid">
    <p>Authorize Google Calendar to create a short-lived Meet event, or paste a manual Meet link if authorization is unavailable.</p>
    ${button("Go Online With Google", { id: "meet-online", icon: "calendar" })}
    <form id="manual-meet-form" class="form-grid">
      <div class="field"><label for="manual-meet">Manual Meet link</label><input id="manual-meet" name="meet_url" placeholder="https://meet.google.com/..."></div>
      ${button("Save Manual Link", { type: "submit", variant: "secondary" })}
    </form>
  </div>`;
}

async function saveMeetSession(session) {
  localStore.set(meetStoreKey, session, 1000 * 60 * 60 * 6);
  const workspace = getSessionState().workspace;
  if (workspace) {
    await updateWorkspaceMeet(workspace.id, {
      active_meet_url: session.meetUrl || null,
      active_meet_event_id: session.eventId || null,
    });
    await refreshSessionContext();
  }
}

async function clearMeetSession(token = "") {
  const session = localStore.get(meetStoreKey);
  if (session?.eventId && token) {
    await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(APP_CONFIG.google.calendarId || "primary")}/events/${encodeURIComponent(session.eventId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }
  localStore.remove(meetStoreKey);
  const workspace = getSessionState().workspace;
  if (workspace) await updateWorkspaceMeet(workspace.id, { active_meet_url: null, active_meet_event_id: null });
}

function requestGoogleToken() {
  return new Promise((resolve, reject) => {
    if (!window.google?.accounts?.oauth2 || !APP_CONFIG.google.clientId) {
      reject(new Error("Google authorization is not ready. Use a manual Meet link or return after Google setup is available."));
      return;
    }
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: APP_CONFIG.google.clientId,
      scope: "https://www.googleapis.com/auth/calendar.events",
      callback: (response) => {
        if (response.error) reject(new Error(response.error));
        else resolve(response.access_token);
      },
    });
    client.requestAccessToken({ prompt: "consent" });
  });
}

async function createMeetEvent(token) {
  const start = new Date(Date.now() + 1000 * 60 * 2);
  const end = new Date(Date.now() + 1000 * 60 * 62);
  const response = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(APP_CONFIG.google.calendarId || "primary")}/events?conferenceDataVersion=1`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      summary: "Craftvoya customer room",
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
      conferenceData: {
        createRequest: {
          requestId: crypto.randomUUID(),
          conferenceSolutionKey: { type: "hangoutsMeet" },
        },
      },
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || "Google Calendar could not create a Meet room.");
  return {
    eventId: data.id,
    meetUrl: data.hangoutLink || data.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === "video")?.uri,
    token,
  };
}

function bindMeetPanel() {
  document.getElementById("meet-online")?.addEventListener("click", async () => {
    const buttonElement = document.getElementById("meet-online");
    setBusy(buttonElement, true, "Authorizing...");
    try {
      const token = await requestGoogleToken();
      const session = await createMeetEvent(token);
      if (!session.meetUrl) throw new Error("Google did not return a Meet URL.");
      await saveMeetSession(session);
      toast("Meet room is online.");
      document.getElementById("meet-panel").innerHTML = renderMeetPanel();
      bindMeetPanel();
    } catch (error) {
      toast(error.message, "error");
    } finally {
      setBusy(buttonElement, false);
    }
  });
  document.getElementById("meet-offline")?.addEventListener("click", async () => {
    const session = localStore.get(meetStoreKey);
    await clearMeetSession(session?.token || "");
    toast("Meet room cleared.");
    document.getElementById("meet-panel").innerHTML = renderMeetPanel();
    bindMeetPanel();
  });
  document.getElementById("manual-meet-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = getFormData(event.currentTarget);
    await saveMeetSession({ meetUrl: values.meet_url, eventId: "" });
    toast("Manual Meet link saved.");
    document.getElementById("meet-panel").innerHTML = renderMeetPanel();
    bindMeetPanel();
  });
}

function renderPlanUsage(snapshot) {
  return `<div class="grid grid--4">
    ${PLAN_FEATURES.map(([key, label]) => {
      const used = Number(snapshot.usage?.[key] || 0);
      const limit = snapshot.currentPlan.limits?.[key];
      return `<article class="record-card">
        <h3>${escapeHtml(label)}</h3>
        <p>${formatPlanLimit(used)} / ${formatPlanLimit(limit)}</p>
      </article>`;
    }).join("")}
  </div>`;
}

function renderPlanCards(snapshot) {
  const currentAmount = Number(snapshot.currentPlan.amount_cents || 0);
  return `<div class="grid grid--3">
    ${snapshot.plans.map((plan) => {
      const planAmount = Number(plan.amount_cents || 0);
      const isCurrent = plan.plan_key === snapshot.planKey;
      const hasPrice = planAmount > 0;
      const isHigherTier = !isCurrent && hasPrice && planAmount > currentAmount;
      const isLowerTier = !isCurrent && planAmount < currentAmount;
      const pillLabel = isCurrent ? "Current" : isHigherTier ? "Upgrade" : hasPrice ? "Package" : "Starter";
      const pillTone = isCurrent ? "success" : "info";
      const action = isCurrent
        ? button("Current Plan", { variant: "secondary", disabled: true })
        : isHigherTier
          ? button(`Upgrade to ${plan.name}`, { variant: "secondary", data: `data-plan-checkout="${escapeHtml(plan.plan_key)}"` })
          : isLowerTier
            ? button("Downgrade unavailable", { variant: "secondary", disabled: true })
            : button("Use Billing Portal", { variant: "secondary", disabled: true });
      return `<article class="record-card">
        <div class="record-meta">
          ${statusPill(pillLabel, pillTone)}
          <span>${formatPlanPrice(plan)} / ${escapeHtml(plan.interval || "month")}${hasPrice ? " excl. VAT" : ""}</span>
        </div>
        <h3>${escapeHtml(plan.name)}</h3>
        <ul>
          <li>${formatPlanLimit(plan.limits.projects)} active projects</li>
          <li>${formatPlanLimit(plan.limits.customers)} customers</li>
          <li>${formatPlanLimit(plan.limits.team_members)} team seat(s)</li>
          <li>${formatPlanLimit(plan.limits.ai_actions)} AI actions/month</li>
        </ul>
        <div class="module-actions">
          ${action}
        </div>
      </article>`;
    }).join("")}
  </div>`;
}

function renderBillingPanel(snapshot, message = "") {
  const pending = snapshot.entitlement?.status === "pending" ? `<div class="inline-alert">Plan checkout is pending. Finish Checkout or return here after payment.</div>` : "";
  const messageHtml = message ? `<div class="inline-alert" data-tone="success">${escapeHtml(message)}</div>` : "";
  return `<div class="grid">
    ${messageHtml}
    ${pending}
    ${renderPlanUsage(snapshot)}
    ${renderPlanCards(snapshot)}
    <div class="module-actions">
      ${button("Manage invoices and payment method", { id: "settings-billing", icon: "payments" })}
    </div>
  </div>`;
}

function bindBillingPanel() {
  async function openPortal(trigger) {
    let redirecting = false;
    setBusy(trigger, true, "Opening Stripe...");
    showPageLoader("Opening Stripe billing portal...");
    try {
      const result = await openBillingPortal();
      if (result.url) {
        redirecting = true;
        showPageLoader("Redirecting to Stripe...");
        window.location.assign(result.url);
      } else {
        document.getElementById("billing-panel").innerHTML = setupState("No billing history", "Upgrade to a paid package before opening billing management.");
      }
    } catch (error) {
      document.getElementById("billing-panel").innerHTML = setupState("Billing setup needed", error.message);
    } finally {
      if (!redirecting) {
        hidePageLoader();
        setBusy(trigger, false);
      }
    }
  }

  document.querySelectorAll("[data-plan-checkout]").forEach((element) => {
    element.addEventListener("click", async () => {
      let redirecting = false;
      setBusy(element, true, "Opening Stripe...");
      showPageLoader("Preparing Stripe package change...");
      try {
        const result = await startPlanCheckout(element.dataset.planCheckout);
        if (result.url) {
          redirecting = true;
          showPageLoader("Redirecting to Stripe checkout...");
          window.location.assign(result.url);
        } else if (result.updated) {
          showPageLoader("Refreshing your package...");
          await refreshSessionContext();
          await refreshBillingPanel(result.message || "Package upgraded.");
          toast(result.message || "Package upgraded.");
        } else toast("Package update did not return a redirect URL.", "error");
      } catch (error) {
        toast(error.message, "error");
      } finally {
        if (!redirecting) {
          hidePageLoader();
          setBusy(element, false);
        }
      }
    });
  });
  document.getElementById("settings-billing")?.addEventListener("click", async () => {
    await openPortal(document.getElementById("settings-billing"));
  });
}

async function refreshBillingPanel(message = "") {
  const panel = document.getElementById("billing-panel");
  try {
    const snapshot = await getBillingSnapshot();
    panel.innerHTML = renderBillingPanel(snapshot, message);
    bindBillingPanel();
  } catch (error) {
    panel.innerHTML = setupState("Billing unavailable", error.message);
  }
}

function activeSettingsMessageElement() {
  return document.querySelector(".settings-panel.is-active [id$='message']") || document.getElementById("settings-message");
}

export async function mountSettings(route = {}) {
  bindSettingsTabs(route?.query?.tab || "profile");
  const settings = await getWorkspaceSettings(getSessionState().workspace.id).catch(() => null);
  if (settings) {
    document.getElementById("settings-company").value = settings.company_name || getSessionState().workspace?.name || "";
    document.getElementById("settings-color").value = settings.brand_color || "#3f604c";
    document.getElementById("settings-prefix").value = settings.invoice_prefix || "CW";
    document.getElementById("settings-org-number").value = settings.organization_number || "";
    document.getElementById("settings-vat-number").value = settings.vat_number || "";
    document.getElementById("settings-address").value = settings.company_address || "";
    document.getElementById("settings-billing-email").value = settings.billing_email || "";
    document.getElementById("settings-phone").value = settings.phone || "";
    document.getElementById("settings-website").value = settings.website || "";
    document.getElementById("settings-vat-rate").value = settings.default_vat_rate ?? 25;
    document.getElementById("settings-labor-rate").value = rateFromCents(settings.default_labor_rate_cents);
    document.getElementById("settings-f-tax").checked = Boolean(settings.f_tax_registered);
    document.getElementById("settings-payment-terms").value = settings.payment_terms || "14 days";
    document.getElementById("settings-payment-instructions").value = settings.payment_instructions || "";
    document.getElementById("settings-bankgiro").value = settings.bankgiro || "";
    document.getElementById("settings-iban").value = settings.iban || "";
    document.getElementById("settings-swish").value = settings.swish_number || "";
  }
  document.getElementById("settings-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      await updateWorkspaceSettings(getSessionState().workspace.id, getFormData(event.currentTarget));
      toast("Settings saved.");
    } catch (error) {
      activeSettingsMessageElement().innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
  document.getElementById("invite-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      const invite = await inviteTeamMember({ workspaceId: getSessionState().workspace.id, ...getFormData(event.currentTarget) });
      document.getElementById("invite-message").innerHTML = invite.email_sent
        ? `<div class="inline-alert" data-tone="success">Invite email sent.</div>`
        : `<div class="inline-alert">Invite created, but email was not sent: ${escapeHtml(invite.email_error)}<br><small>Invite link: ${escapeHtml(invite.invite_url)}</small></div>`;
    } catch (error) {
      document.getElementById("invite-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
  if (route?.query?.session_id) {
    try {
      await reconcilePlanCheckout(route.query.session_id);
      await refreshSessionContext();
      await refreshBillingPanel("Package updated from Checkout.");
    } catch (error) {
      document.getElementById("billing-panel").innerHTML = setupState("Plan update needs attention", error.message);
    }
  } else {
    await refreshBillingPanel(route?.query?.billing === "canceled" ? "Checkout was canceled; your package did not change." : "");
  }
  document.getElementById("meet-panel").innerHTML = renderMeetPanel();
  bindMeetPanel();
}
