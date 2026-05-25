import { listAiJobs, runAiAction } from "../api/ai.js";
import { listCustomers } from "../api/customers.js";
import { uploadWorkspaceFile } from "../api/files.js";
import { createProject, listProjects, PROJECT_STATUSES } from "../api/projects.js";
import { getWorkspaceSettings } from "../api/workspaces.js";
import { getSessionState } from "../state/session.js";
import { applyScopeToCustomers, applyScopeToProjects, defaultCustomerId, getWorkScope, workScopeLabel } from "../state/workScope.js";
import { button, dateLabel, emptyState, escapeHtml, getFormData, linkButton, loadingState, processLoader, setBusy, statusPill, toast } from "../ui/components.js";

const projectTypes = [
  "Kitchen renovation",
  "Bathroom renovation",
  "Roofing",
  "Painting exterior",
  "Painting interior",
  "Deck or patio",
  "Flooring",
  "Electrical",
  "General contracting",
  "Other",
];

let projects = [];
let customers = [];
let workspaceSettings = null;
let pendingProjectDraft = null;

const assistantTabs = [
  { key: "build", label: "AI helpers" },
  { key: "history", label: "History" },
];

function activeAssistantTab(route) {
  const tab = route?.query?.tab || "build";
  return assistantTabs.some((item) => item.key === tab) ? tab : "build";
}

function tabClass(key, active) {
  return key === active ? "is-active" : "";
}

function tabHidden(key, active) {
  return key === active ? "" : " hidden";
}

export function renderAssistant(route) {
  const activeTab = activeAssistantTab(route);
  const scope = getWorkScope();
  const hasProjectScope = scope.type === "project" && Boolean(scope.id);
  const projectHref = hasProjectScope ? `#/app/projects?project=${encodeURIComponent(scope.id)}` : "#/app/projects";
  const projectNote = hasProjectScope
    ? `Selected project: ${workScopeLabel(scope).replace(/^Project:\s*/i, "")}`
    : "Project helpers need a selected project workspace.";
  return `<section class="module">
    <header class="module-header">
      <div>
        <h1>AI tools</h1>
      </div>
    </header>
    <div class="segmented module-tabs assistant-tabs">
      ${assistantTabs.map((tab) => `<button type="button" data-assistant-tab="${tab.key}" class="${tabClass(tab.key, activeTab)}">${escapeHtml(tab.label)}</button>`).join("")}
    </div>
    <div class="assistant-tab-panel" data-assistant-panel="build"${tabHidden("build", activeTab)}>
      <div class="assistant-workspace">
        <div class="assistant-scope-note">
          <span>Current scope</span>
          <strong>${escapeHtml(workScopeLabel(scope))}</strong>
        </div>
        <div class="assistant-helper-grid">
          <article class="assistant-helper-card">
            <div class="assistant-step">1</div>
            <h2>Project intake</h2>
            <p>Turn a customer message or call note into reviewed intake with contact, address, scope, missing info, and next action.</p>
            ${linkButton("Start with AI", "#/app/leads?action=ai", { variant: "soft", icon: "assistant" })}
          </article>
          <article class="assistant-helper-card">
            <div class="assistant-step">2</div>
            <h2>Agreement</h2>
            <p>Create one reviewed agreement draft from complete intake, price, VAT, assumptions, terms, and customer details.</p>
            ${linkButton("Draft agreement", "#/app/offers?action=new", { variant: "secondary", icon: "offers" })}
          </article>
          <article class="assistant-helper-card ${hasProjectScope ? "" : "is-locked"}">
            <div class="assistant-step">3</div>
            <h2>Project work</h2>
            <p>Status updates, task lists, and added-work notes belong inside the active project workspace.</p>
            <div class="inline-alert" data-tone="${hasProjectScope ? "success" : "warning"}">${escapeHtml(projectNote)}</div>
            ${linkButton(hasProjectScope ? "Open project helpers" : "Select project", projectHref, { variant: hasProjectScope ? "soft" : "secondary", icon: "projects" })}
          </article>
        </div>
      </div>
    </div>
    <div class="assistant-tab-panel" data-assistant-panel="history"${tabHidden("history", activeTab)}>
      <section class="assistant-history-panel"><h2>Past AI work</h2><div id="assistant-jobs">${loadingState("Loading AI jobs...")}</div></section>
    </div>
  </section>`;
}

function customerOptions(selected = defaultCustomerId(projects)) {
  return `<option value="" ${selected ? "" : "selected"} disabled>Select customer</option>${customers.map((customer) => `<option value="${customer.id}" ${selected === customer.id ? "selected" : ""}>${escapeHtml(customer.name)}</option>`).join("")}`;
}

function projectStatusOptions(selected = "Planning") {
  return PROJECT_STATUSES.map((status) => `<option ${selected === status ? "selected" : ""}>${escapeHtml(status)}</option>`).join("");
}

function numberFromAi(value, fallback = 0) {
  const number = typeof value === "number" ? value : Number(String(value || "").replace(/[^\d.,-]/g, "").replace(",", "."));
  return Number.isFinite(number) ? Math.max(0, number) : fallback;
}

function defaultLaborRate() {
  const cents = Number(workspaceSettings?.default_labor_rate_cents);
  return Number.isFinite(cents) ? Math.round(cents / 100) : 650;
}

function textValue(value, fallback = "") {
  const text = String(value || "").trim();
  return text || fallback;
}

function renderAiOutput(output = {}) {
  const lines = [
    output.summary,
    output.project_description,
    output.pricing_note,
    output.amount ? `Estimated value: ${numberFromAi(output.amount).toLocaleString("en-US")} SEK` : "",
    Array.isArray(output.assumptions) ? `Assumptions: ${output.assumptions.join("; ")}` : "",
    Array.isArray(output.risks) ? `Risks: ${output.risks.join("; ")}` : "",
  ].filter(Boolean);
  return lines.join("\n\n") || "Assistant job completed.";
}

function draftFromAi(values, output = {}) {
  const projectName = textValue(values.name, textValue(output.project_name, `${values.project_type} project`));
  const projectDescription = textValue(values.description, textValue(output.project_description, renderAiOutput(output) || values.prompt));
  const projectBudget = values.budget || numberFromAi(output.amount);
  return {
    customer_id: values.customer_id,
    project_type: values.project_type,
    source_prompt: values.prompt,
    project: {
      name: projectName,
      address: values.address || "",
      status: values.status || "Planning",
      budget: projectBudget || "",
      start_date: values.start_date || "",
      end_date: values.end_date || "",
      description: projectDescription,
    },
  };
}

function renderDraftReview(draft) {
  return `<section class="ai-draft-review">
    <div class="inline-alert" data-tone="info">AI project draft ready. Review it before saving. Create the agreement when the scope and price are stable.</div>
    <div class="ai-draft-grid">
      <div class="ai-draft-panel">
        <h3>Project draft</h3>
        <div class="form-grid">
          <div class="field"><label for="draft-project-name">Project name</label><input id="draft-project-name" value="${escapeHtml(draft.project.name)}"></div>
          <div class="field"><label for="draft-project-address">Address</label><input id="draft-project-address" value="${escapeHtml(draft.project.address)}"></div>
          <div class="form-grid form-grid--2">
            <div class="field"><label for="draft-project-status">Status</label><select id="draft-project-status">${projectStatusOptions(draft.project.status)}</select></div>
            <div class="field"><label for="draft-project-budget">Budget</label><input id="draft-project-budget" type="text" inputmode="numeric" pattern="[0-9 .,-]*" autocomplete="off" value="${escapeHtml(draft.project.budget)}"></div>
          </div>
          <div class="form-grid form-grid--2">
            <div class="field"><label for="draft-project-start">Start date</label><input id="draft-project-start" type="date" value="${escapeHtml(draft.project.start_date)}"></div>
            <div class="field"><label for="draft-project-end">End date</label><input id="draft-project-end" type="date" value="${escapeHtml(draft.project.end_date)}"></div>
          </div>
          <div class="field"><label for="draft-project-description">Description</label><textarea id="draft-project-description">${escapeHtml(draft.project.description)}</textarea></div>
        </div>
      </div>
    </div>
    <div id="builder-draft-save-message"></div>
    <div class="module-actions">
      ${button("Save project", { id: "builder-save-draft", type: "button", icon: "plus" })}
    </div>
  </section>`;
}

function draftFieldValue(id) {
  return document.getElementById(id)?.value || "";
}

function reviewedDraftValues() {
  if (!pendingProjectDraft) throw new Error("Generate a draft before saving.");
  return {
    customer_id: pendingProjectDraft.customer_id,
    project: {
      name: textValue(draftFieldValue("draft-project-name"), pendingProjectDraft.project.name),
      address: draftFieldValue("draft-project-address"),
      status: draftFieldValue("draft-project-status") || "Planning",
      budget: draftFieldValue("draft-project-budget"),
      start_date: draftFieldValue("draft-project-start"),
      end_date: draftFieldValue("draft-project-end"),
      description: draftFieldValue("draft-project-description"),
    },
  };
}

function renderJobs(jobs) {
  if (!jobs.length) return emptyState("No AI jobs yet", "AI intake drafts, agreement drafts, and project helper output will appear here.");
  return `<div class="grid">${jobs.map((job) => `<article class="record-card">
    <div class="record-meta">${statusPill(job.status || "queued", job.status === "completed" ? "success" : job.status === "failed" ? "danger" : "warning")}<span>${dateLabel(job.created_at)}</span></div>
    <h3>${escapeHtml(job.action || "assistant")}</h3>
    <p>${escapeHtml(job.error_message || job.output_payload?.summary || job.prompt || "AI job")}</p>
  </article>`).join("")}</div>`;
}

function setAssistantFlowState(step) {
  const order = ["context", "draft", "save"];
  const activeIndex = order.indexOf(step);
  document.querySelectorAll("[data-flow-step]").forEach((element) => {
    const index = order.indexOf(element.dataset.flowStep);
    const state = index < activeIndex ? "complete" : index === activeIndex ? "active" : "";
    if (state) element.dataset.state = state;
    else delete element.dataset.state;
  });
}

async function loadJobs() {
  const jobs = await listAiJobs(10);
  document.getElementById("assistant-jobs").innerHTML = renderJobs(jobs);
}

async function hydrateSelectors() {
  const workspaceId = getSessionState().workspace?.id;
  const [allProjects, allCustomers, settings] = await Promise.all([
    listProjects(),
    listCustomers(),
    workspaceId ? getWorkspaceSettings(workspaceId).catch(() => null) : null,
  ]);
  projects = applyScopeToProjects(allProjects);
  customers = applyScopeToCustomers(allCustomers, allProjects);
  workspaceSettings = settings;
  const customerSelect = document.getElementById("builder-customer");
  if (customerSelect) customerSelect.innerHTML = customerOptions();
  const builderMessage = document.getElementById("project-offer-message");
  if (builderMessage && !customers.length) {
    builderMessage.innerHTML = `<div class="inline-alert">Create a customer before creating a project. <a href="#/app/customers">Open Customers</a></div>`;
  }
}

function bindDraftSave() {
  document.getElementById("builder-save-draft")?.addEventListener("click", async (event) => {
    const trigger = event.currentTarget;
    const message = document.getElementById("project-offer-message");
    const image = document.getElementById("builder-image")?.files?.[0] || null;
    setBusy(trigger, true, "Saving...");
    try {
      const draft = reviewedDraftValues();
      const project = await createProject({
        customer_id: draft.customer_id,
        name: draft.project.name,
        address: draft.project.address,
        status: draft.project.status,
        budget: draft.project.budget,
        start_date: draft.project.start_date,
        end_date: draft.project.end_date,
        description: draft.project.description,
      });
      if (image) {
        await uploadWorkspaceFile(image, {
          project_id: project.id,
          customer_id: draft.customer_id,
          category: "Project",
          visibility: "Team",
          notes: `Source image for AI-created ${pendingProjectDraft.project_type} project.`,
        });
      }
      pendingProjectDraft = null;
      document.getElementById("project-offer-form")?.reset();
      setAssistantFlowState("save");
      await hydrateSelectors().catch((error) => console.warn("Builder selectors could not refresh", error));
      message.innerHTML = `<div class="inline-alert" data-tone="success">Saved project "${escapeHtml(project.name)}". <a href="#/app/projects?project=${project.id}">Open project</a></div>`;
      toast("Project saved.");
    } catch (error) {
      toast(error.message, "error");
      const errorTarget = document.getElementById("builder-draft-save-message") || message;
      errorTarget.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(trigger, false);
    }
  });
}

function bindProjectOfferBuilder() {
  document.getElementById("project-offer-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitter = form.querySelector("button[type='submit']");
    const message = document.getElementById("project-offer-message");
    const image = document.getElementById("builder-image")?.files?.[0] || null;
    setBusy(submitter, true, "Drafting...");
    if (message) message.innerHTML = processLoader("AI is drafting the project...");
    setAssistantFlowState("context");
    try {
      const values = getFormData(form);
      if (!values.customer_id) throw new Error("Choose a customer before creating a project draft.");
      if (!String(values.prompt || "").trim()) throw new Error("Describe the work scope before generating a draft.");
      const customer = customers.find((item) => item.id === values.customer_id) || null;
      const result = await runAiAction({
        action: "create_project_draft",
        prompt: values.prompt,
        context: {
          customer,
          project_type: values.project_type,
          area: values.area,
          labor_rate: defaultLaborRate(),
          project: {
            name: values.name,
            address: values.address,
            status: values.status,
            budget: values.budget,
            start_date: values.start_date,
            end_date: values.end_date,
            description: values.description,
          },
          source_image: image ? { name: image.name, type: image.type, size: image.size } : null,
        },
        customerId: values.customer_id || null,
      });
      pendingProjectDraft = draftFromAi(values, result.output || {});
      message.innerHTML = renderDraftReview(pendingProjectDraft);
      setAssistantFlowState("draft");
      bindDraftSave();
      await loadJobs();
    } catch (error) {
      toast(error.message, "error");
      message.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

function selectAssistantTab(tab) {
  const active = assistantTabs.some((item) => item.key === tab) ? tab : "build";
  document.querySelectorAll("[data-assistant-tab]").forEach((element) => {
    element.classList.toggle("is-active", element.dataset.assistantTab === active);
  });
  document.querySelectorAll("[data-assistant-panel]").forEach((element) => {
    element.hidden = element.dataset.assistantPanel !== active;
  });
}

export async function mountAssistant() {
  document.querySelectorAll("[data-assistant-tab]").forEach((element) => {
    element.addEventListener("click", () => selectAssistantTab(element.dataset.assistantTab));
  });
  bindProjectOfferBuilder();
  await hydrateSelectors().catch((error) => {
    toast(error.message, "error");
    const customerSelect = document.getElementById("builder-customer");
    if (customerSelect) customerSelect.innerHTML = `<option value="">Customers unavailable</option>`;
  });
  await loadJobs().catch((error) => {
    document.getElementById("assistant-jobs").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  });
}
