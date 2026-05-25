import { runAiAction } from "../api/ai.js";
import { listCustomers } from "../api/customers.js";
import { createMessage } from "../api/messages.js";
import { createProject, deleteProjectBundle, getProjectWorkspace, listProjects, PROJECT_STATUSES, updateProject } from "../api/projects.js";
import { applyScopeToCustomers, applyScopeToProjects, defaultCustomerId } from "../state/workScope.js";
import { button, closeModal, dateLabel, emptyState, escapeHtml, formatMoney, getFormData, loadingState, processLoader, setBusy, showModal, statusPill, timeline, toast, workflowRail } from "../ui/components.js";

let projectCache = [];
let customerCache = [];
let selectedProjectWorkspace = null;
const TASK_PRIORITIES = ["Low", "Normal", "High", "Urgent"];

export function renderProjects() {
  return `<section class="module">
    <header class="module-header">
      <div>
        <h1>Project workspaces</h1>
      </div>
    </header>
    <div class="module-actions module-actions--primary" id="project-actions"></div>
    <div id="project-module-body">${loadingState("Loading projects...")}</div>
  </section>`;
}

function tone(status) {
  if (status === "Completed") return "success";
  if (status === "Waiting") return "warning";
  if (status === "Archived") return "danger";
  return "info";
}

function projectFlowRecords(project = {}, context = {}) {
  return {
    offers: Array.isArray(context.offers) ? context.offers : Array.isArray(project.offers) ? project.offers : [],
    contracts: Array.isArray(context.contracts) ? context.contracts : Array.isArray(project.contracts) ? project.contracts : [],
  };
}

function hasStatus(records = [], status) {
  return records.some((record) => record.status === status);
}

function projectFlowState(project = {}, context = {}) {
  const { offers, contracts } = projectFlowRecords(project, context);
  if (project.status === "Archived") return { stage: 0, note: "Archived", tone: "danger" };
  if (project.status === "Completed") return { stage: 3, note: "Project completed", tone: "success" };
  if (hasStatus(contracts, "Accepted")) return { stage: 3, note: "Agreement signed. Work can proceed", tone: "success" };
  if (hasStatus(contracts, "Sent")) return { stage: 2, note: "Agreement sent for signature", tone: "info" };
  if (hasStatus(contracts, "Draft")) return { stage: 1, note: "Agreement draft ready", tone: "info" };
  if (hasStatus(offers, "Sent")) return { stage: 1, note: "Change approval sent", tone: "info" };
  if (hasStatus(offers, "Rejected")) return { stage: 1, note: "Change rejected", tone: "danger" };
  if (hasStatus(offers, "Draft")) return { stage: 1, note: "Draft change approval", tone: "warning" };
  if (project.status === "Waiting") return { stage: 1, note: "Waiting on agreement or signature", tone: "warning" };
  return { stage: 3, note: "Project workspace is active", tone: "info" };
}

function renderProjectFlow(project = {}, context = {}) {
  const flow = projectFlowState(project, context);
  return workflowRail(["Intake", "Agreement", "Signature", "Work"], flow.stage, flow.note, { tone: flow.tone, label: "Project intake to work workflow", className: "project-flow workflow-rail--compact" });
}

function projectPortalUrl(code) {
  return `${window.location.origin}${window.location.pathname}#/portal/${encodeURIComponent(code || "")}`;
}

function openProjectPortal(code) {
  if (!code) {
    toast("This project does not have a portal code yet.", "error");
    return;
  }
  window.location.hash = `#/portal/${encodeURIComponent(code)}`;
}

async function copyProjectPortalLink(code) {
  if (!code) {
    toast("This project does not have a portal code yet.", "error");
    return;
  }
  const url = projectPortalUrl(code);
  try {
    await navigator.clipboard.writeText(url);
    toast("Portal link copied.");
  } catch {
    showModal("Customer portal link", `<div class="form-grid"><p>${escapeHtml(url)}</p></div>`);
  }
}

function bindProjectPortalActions(root = document) {
  root.querySelectorAll("[data-portal-project]").forEach((element) => {
    if (element.dataset.portalBound) return;
    element.dataset.portalBound = "true";
    element.addEventListener("click", () => openProjectPortal(element.dataset.portalProject));
  });
  root.querySelectorAll("[data-copy-project-portal]").forEach((element) => {
    if (element.dataset.portalCopyBound) return;
    element.dataset.portalCopyBound = "true";
    element.addEventListener("click", () => copyProjectPortalLink(element.dataset.copyProjectPortal));
  });
}

function renderProjectList(projects) {
  if (!projects.length) return emptyState("No projects yet", "Start a project when the agreement is signed, or create one manually when work is already agreed.");
  return `<div class="grid">${projects.map((project) => `<article class="record-card">
    ${renderProjectFlow(project)}
    <div class="record-meta">${statusPill(project.status, tone(project.status))}<span>${formatMoney(project.budget_cents || 0)}</span></div>
    <h3>${escapeHtml(project.name)}</h3>
    <p>${escapeHtml(project.customers?.name ? `${project.customers.name} - ${project.description || project.address || "No description yet."}` : project.description || project.address || "Customer required")}</p>
    <div class="progress-bar"><span style="--progress: ${Math.min(100, project.progress || 0)}%"></span></div>
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-open-project="${project.id}">Open</button>
      <button class="button button--soft" type="button" data-portal-project="${project.portal_access_code || ""}">Customer Portal</button>
    </div>
  </article>`).join("")}</div>`;
}

async function loadProjects() {
  const [allProjects, allCustomers] = await Promise.all([listProjects(), listCustomers()]);
  projectCache = applyScopeToProjects(allProjects);
  customerCache = applyScopeToCustomers(allCustomers, allProjects);
  renderProjectBody();
}

function bindProjectList() {
  document.querySelectorAll("[data-open-project]").forEach((element) => {
    element.addEventListener("click", () => loadProjectDetail(element.dataset.openProject));
  });
  bindProjectPortalActions();
}

async function loadProjectDetail(projectId) {
  const root = document.getElementById("project-module-body");
  root.innerHTML = loadingState("Loading project workspace...");
  try {
    const data = await getProjectWorkspace(projectId);
    const project = { ...(data.project || {}), id: data.project?.id || projectId };
    selectedProjectWorkspace = { ...data, project };
    renderProjectBody();
  } catch (error) {
    root.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  }
}

function renderProjectActivity(data) {
  const updates = data?.updates || [];
  if (!updates.length) {
    return emptyState("No project activity yet", "Project changes, messages, files, agreements, tasks, and payments will appear here automatically.");
  }
  return timeline(updates.slice(0, 12).map((item) => ({
    title: item.title || item.status || "Project activity",
    body: item.body || "",
    meta: `${item.status || "Activity"} - ${dateLabel(item.created_at)}`,
  })));
}

function projectContentActions() {
  return `<article class="card project-ai-help-card">
    <div class="card__body form-grid">
      <h3>AI project help</h3>
      <div class="module-actions">
        ${button("Status update", { variant: "soft", icon: "message", data: 'data-project-ai-action="customer_update"' })}
        ${button("Task list", { variant: "secondary", icon: "tasks", data: 'data-project-ai-action="project_tasks"' })}
        ${button("Added work", { variant: "secondary", icon: "offers", data: 'data-project-ai-action="added_work"' })}
      </div>
      <div id="project-ai-message"></div>
    </div>
  </article>`;
}

function renderWorkspaceDetail(data) {
  const project = data?.project;
  if (!project) return emptyState("Select a project", "Open a project to manage status, files, money, and messages.");
  return `<div class="grid">
      <article class="record-card">
        ${renderProjectFlow(project, data)}
        <div class="record-meta">${statusPill(project.status, tone(project.status))}<span>${project.progress || 0}% complete</span></div>
        <h3>${escapeHtml(project.name)}</h3>
        <p>${escapeHtml(project.description || project.address || "")}</p>
        <p><strong>Customer:</strong> ${escapeHtml(project.customers?.name || "Customer required")}</p>
        <div class="progress-bar"><span style="--progress: ${Math.min(100, project.progress || 0)}%"></span></div>
        <div class="module-actions project-summary-actions">
          <button class="button button--secondary" type="button" data-edit-project="${project.id}">Edit Details</button>
          ${project.status === "Completed"
            ? statusPill("Completed", "success")
            : `<button class="button button--secondary project-complete-button" type="button" data-project-complete="${project.id}">Complete...</button>`}
          <button class="button button--secondary project-delete-button" type="button" data-project-delete="${project.id}">Delete...</button>
        </div>
      </article>
      ${projectContentActions()}
      <div class="grid grid--2 project-shortcut-grid">
        <article class="record-card project-portal-shortcut">
          <h3>Customer portal</h3>
          <p>The customer view for progress, media, agreements, change requests, payment requests, and messages.</p>
          <small>Portal code: ${escapeHtml(project.portal_access_code || "Not available")}</small>
          <div class="module-actions">
            <button class="button button--soft" type="button" data-portal-project="${project.portal_access_code || ""}">Open portal</button>
            <button class="button button--secondary" type="button" data-copy-project-portal="${project.portal_access_code || ""}">Copy link</button>
          </div>
        </article>
        <a class="record-card project-shortcut-card" href="#/app/tasks?project=${project.id}" aria-label="Open tasks for ${escapeHtml(project.name)}"><h3>Tasks</h3><p>${data.tasks.length} task(s)</p><span>Open tasks</span></a>
        <a class="record-card project-shortcut-card" href="#/app/files?project=${project.id}" aria-label="Open files for ${escapeHtml(project.name)}"><h3>Files</h3><p>${data.files.length} file(s)</p><span>Open files</span></a>
        <a class="record-card project-shortcut-card" href="#/app/offers?project=${project.id}" aria-label="Open change approvals for ${escapeHtml(project.name)}"><h3>Changes</h3><p>${data.offers.length} approval(s)</p><span>Open changes</span></a>
        <a class="record-card project-shortcut-card" href="#/app/contracts?project=${project.id}" aria-label="Open agreements for ${escapeHtml(project.name)}"><h3>Agreements</h3><p>${data.contracts.length} agreement(s)</p><span>Open agreements</span></a>
        <a class="record-card project-shortcut-card" href="#/app/payments?project=${project.id}" aria-label="Open payments for ${escapeHtml(project.name)}"><h3>Payments</h3><p>${data.payments.length} request(s)</p><span>Open payments</span></a>
        <a class="record-card project-shortcut-card" href="#/app/messages?project=${project.id}" aria-label="Open messages for ${escapeHtml(project.name)}"><h3>Messages</h3><p>${data.messages.length} message(s)</p><span>Open messages</span></a>
      </div>
      <article class="card project-activity-card">
        <div class="card__body form-grid">
          <h3>Project activity</h3>
          ${renderProjectActivity(data)}
        </div>
      </article>
    </div>`;
}

function renderProjectBody() {
  const root = document.getElementById("project-module-body");
  if (!root) return;
  renderProjectActions();
  if (selectedProjectWorkspace) {
    root.innerHTML = renderWorkspaceDetail(selectedProjectWorkspace);
    bindProjectDetailActions();
    return;
  }
  root.innerHTML = renderProjectList(projectCache);
  bindProjectList();
}

function renderProjectActions() {
  const root = document.getElementById("project-actions");
  if (!root) return;
  root.classList.toggle("project-actions--detail", Boolean(selectedProjectWorkspace));
  root.innerHTML = selectedProjectWorkspace
    ? `<button class="button button--secondary" type="button" id="project-back">Back to Projects</button>`
    : button("Add Agreed Project", { id: "project-new", icon: "plus" });
  document.getElementById("project-back")?.addEventListener("click", () => {
    selectedProjectWorkspace = null;
    renderProjectBody();
  });
  document.getElementById("project-new")?.addEventListener("click", () => openProjectModal());
}

function bindProjectDetailActions() {
  const project = selectedProjectWorkspace?.project;
  if (!project) return;
  bindProjectPortalActions();
  document.querySelector("[data-edit-project]")?.addEventListener("click", () => openProjectModal(project));
  document.querySelectorAll("[data-project-ai-action]").forEach((element) => {
    element.addEventListener("click", () => openProjectAiPrompt(element.dataset.projectAiAction));
  });
  document.querySelector("[data-project-complete]")?.addEventListener("click", async () => {
    const pendingOffer = (selectedProjectWorkspace?.offers || []).find((offer) => offer.status === "Sent");
    const pendingContract = (selectedProjectWorkspace?.contracts || []).find((contract) => contract.status === "Sent");
    if (pendingOffer || pendingContract) {
      toast("Customer approvals must be accepted before marking the project complete.", "error");
      return;
    }
    openCompleteProjectModal(project);
  });
  document.querySelector("[data-project-delete]")?.addEventListener("click", () => openDeleteProjectModal(project));
}

function openCompleteProjectModal(project) {
  showModal("Complete project", `<form id="project-complete-form" class="form-grid">
    <p>This will mark the project as completed and set progress to 100%.</p>
    <label class="check-row"><input type="checkbox" name="confirmed" value="true" required> The work is finished and customer approvals are handled.</label>
    <div id="project-complete-message"></div>
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-modal-close>Cancel</button>
      ${button("Mark Complete", { type: "submit", icon: "settings" })}
    </div>
  </form>`);
  document.getElementById("project-complete-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true, "Completing...");
    try {
      const values = getFormData(event.currentTarget);
      if (values.confirmed !== "true") throw new Error("Confirm the project is ready to complete.");
      await updateProject(project.id, { status: "Completed", progress: 100 });
      closeModal();
      toast("Project marked completed.");
      await loadProjects();
      await loadProjectDetail(project.id);
    } catch (error) {
      document.getElementById("project-complete-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

function deleteProjectSummary(result = {}) {
  const parts = ["Project deleted"];
  if (result.lead_deleted) parts.push("project intake removed");
  if (result.customer_deleted) {
    parts.push("customer removed");
  } else if (result.customer_id) {
    parts.push("customer kept because it is used elsewhere");
  }
  if (result.storage?.errors?.length) parts.push("file storage cleanup needs review");
  return `${parts.join(", ")}.`;
}

function openDeleteProjectModal(project) {
  showModal("Delete project", `<form id="project-delete-form" class="form-grid">
    <div class="inline-alert" data-tone="warning">Admin action. This deletes the project workspace, activity, tasks, files, messages, payment requests, agreements, and change approvals. The linked project intake is removed when it is not used elsewhere. The customer is removed only when no other records still use that customer.</div>
    <p><strong>${escapeHtml(project.name || "This project")}</strong></p>
    <label class="check-row"><input type="checkbox" name="confirmed" value="true" required> I understand this cannot be undone.</label>
    <div class="field">
      <label for="project-delete-confirm">Type DELETE to confirm</label>
      <input id="project-delete-confirm" name="confirm_text" autocomplete="off" required>
    </div>
    <div id="project-delete-message"></div>
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-modal-close>Cancel</button>
      ${button("Delete project", { type: "submit", variant: "danger" })}
    </div>
  </form>`);
  document.getElementById("project-delete-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true, "Deleting...");
    try {
      const values = getFormData(event.currentTarget);
      if (values.confirmed !== "true" || String(values.confirm_text || "").trim() !== "DELETE") {
        throw new Error("Confirm the delete action by checking the box and typing DELETE.");
      }
      const result = await deleteProjectBundle(project.id);
      closeModal();
      selectedProjectWorkspace = null;
      toast(deleteProjectSummary(result), result.storage?.errors?.length ? "error" : "success");
      await loadProjects();
    } catch (error) {
      const message = document.getElementById("project-delete-message");
      if (message) {
        message.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
      } else {
        toast(error.message, "error");
      }
    } finally {
      setBusy(submitter, false);
    }
  });
}

function projectAiContext(data = selectedProjectWorkspace) {
  const project = data?.project || {};
  return {
    project,
    customer: project.customers || null,
    updates: (data?.updates || []).slice(0, 8),
    tasks: (data?.tasks || []).slice(0, 12),
    offers: (data?.offers || []).slice(0, 6),
    contracts: (data?.contracts || []).slice(0, 6),
    payments: (data?.payments || []).slice(0, 6),
    files: (data?.files || []).slice(0, 8).map((file) => ({ name: file.file_name, category: file.category, notes: file.notes })),
    messages: (data?.messages || []).slice(0, 8).map((message) => ({ role: message.sender_role, visibility: message.visibility, body: message.body, created_at: message.created_at })),
  };
}

function aiOutputText(output = {}) {
  const lines = [
    output.body,
    output.summary,
    output.project_description,
    output.pricing_note,
    Array.isArray(output.customer_decisions) ? `Customer decisions: ${output.customer_decisions.join("; ")}` : "",
    Array.isArray(output.next_steps) ? `Next steps: ${output.next_steps.join("; ")}` : "",
    Array.isArray(output.assumptions) ? `Assumptions: ${output.assumptions.join("; ")}` : "",
  ].filter(Boolean);
  return lines.join("\n\n") || "AI draft created.";
}

function projectAiPrompt(action, userInput = "") {
  const prompts = {
    customer_update: "Write a concise customer-facing progress update for this project. Use plain language, mention current progress, next steps, and any customer decisions needed. Return JSON with title and body.",
    project_tasks: "Create a short practical task list for the remaining project work. Return JSON with title, summary, and tasks. tasks must be an array of objects with title, priority, due_date when a real date is known, and checklist as an array of short checklist items.",
    added_work: "Draft a project amendment note for additional work added after the project started. If the user provides an added cost, write it as a customer approval request. If no cost is provided, do not invent one. Do not invent legal commitments. Return JSON with title, body, assumptions, customer_decisions, and tasks. tasks must be practical follow-up tasks for the team.",
  };
  const input = typeof userInput === "object" && userInput !== null ? userInput : { request: userInput };
  const request = String(input.request || "").trim();
  const amount = String(input.amount || "").trim();
  const costLine = action === "added_work"
    ? `Added cost supplied by user: ${amount || "none supplied"}. Currency: ${input.currency || "SEK"}.`
    : "";
  return `${prompts[action] || prompts.customer_update}\n\nUser input: ${request}${costLine ? `\n${costLine}` : ""}`;
}

function projectAiInputConfig(action) {
  const configs = {
    customer_update: {
      title: "Draft status update",
      label: "What should the update mention?",
      placeholder: "Example: demolition is done, electrical rough-in starts tomorrow, customer needs to confirm tile color.",
      button: "Draft Update",
    },
    project_tasks: {
      title: "Draft task list",
      label: "What work should become tasks?",
      placeholder: "Example: plan remaining fence work, order extra posts, book machine for Friday, call customer before digging.",
      button: "Draft Tasks",
    },
    added_work: {
      title: "Draft added work",
      label: "What extra work or change was added?",
      placeholder: "Example: customer asked to extend the fence by 6 meters and add a gate. Need to confirm material and added cost.",
      button: "Draft Added Work",
      amount: true,
    },
  };
  return configs[action] || configs.customer_update;
}

function openProjectAiPrompt(action) {
  const config = projectAiInputConfig(action);
  showModal(config.title, `<form id="project-ai-prompt-form" class="form-grid">
    <div class="field">
      <label for="project-ai-prompt">${escapeHtml(config.label)}</label>
      <textarea id="project-ai-prompt" name="request" required placeholder="${escapeHtml(config.placeholder)}"></textarea>
    </div>
    ${config.amount ? `<div class="field"><label for="project-ai-added-cost">Added cost, if any</label><small>If this is above 0, the customer must approve it in the portal before the project is completed.</small><input id="project-ai-added-cost" name="amount" type="text" inputmode="numeric" pattern="[0-9 .,-]*" autocomplete="off" placeholder="Example: 12000"></div>` : ""}
    <div id="project-ai-prompt-message"></div>
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-modal-close>Close</button>
      ${button(config.button, { type: "submit", icon: "assistant" })}
    </div>
  </form>`);
  document.getElementById("project-ai-prompt-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    const values = getFormData(event.currentTarget);
    const input = action === "added_work"
      ? { request: values.request, amount: values.amount, currency: "SEK" }
      : values.request;
    await runProjectAiAction(action, submitter, input, "project-ai-prompt-message");
  });
}

async function runProjectAiAction(action, trigger, userInput = "", messageId = "project-ai-message") {
  const project = selectedProjectWorkspace?.project;
  const message = document.getElementById(messageId);
  if (!project) return;
  setBusy(trigger, true, "Drafting...");
  if (message) message.innerHTML = processLoader("AI is drafting project help...");
  const input = typeof userInput === "object" && userInput !== null ? userInput : { request: userInput };
  const request = String(input.request || "").trim();
  try {
    const result = await runAiAction({
      action,
      prompt: projectAiPrompt(action, input),
      context: {
        ...projectAiContext(),
        user_request: request,
        added_cost_amount: input.amount || "",
        added_cost_currency: input.currency || "SEK",
      },
      projectId: project.id,
      customerId: project.customer_id || null,
    });
    if (action === "customer_update") {
      openCustomerUpdateDraft(result.output || {});
    } else if (action === "project_tasks") {
      openTaskPlanDraft(result.output || {});
    } else if (action === "added_work") {
      openAddedWorkDraft(result.output || {}, input);
    } else {
      openProjectAiResult("Project draft", result.output || {});
    }
  } catch (error) {
    toast(error.message, "error");
    if (message) message.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  } finally {
    setBusy(trigger, false);
  }
}

function openProjectAiResult(title, output = {}) {
  showModal(title, `<div class="form-grid">
    <div class="signature-box"><p>${escapeHtml(aiOutputText(output))}</p></div>
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-modal-close>Close</button>
    </div>
  </div>`);
}

function validTaskPriority(value) {
  return TASK_PRIORITIES.includes(value) ? value : "Normal";
}

function validDate(value) {
  const text = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

function amountToCents(value) {
  const text = String(value ?? "").trim();
  if (!text) return 0;
  const compact = text.replace(/\s/g, "").replace(/[^\d.,-]/g, "");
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
  return Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100)) : 0;
}

function checklistFromAi(item = {}) {
  const raw = Array.isArray(item.checklist) ? item.checklist : Array.isArray(item.steps) ? item.steps : [];
  return raw.map((entry) => typeof entry === "string" ? entry : entry?.label || entry?.title || "").filter(Boolean);
}

function tasksFromAi(output = {}) {
  const raw = Array.isArray(output.tasks) ? output.tasks : Array.isArray(output.next_steps) ? output.next_steps : [];
  return raw.map((item, index) => {
    if (typeof item === "string") {
      return { title: item, priority: "Normal", due_date: "", checklist: [] };
    }
    const title = item?.title || item?.task || item?.name || `Task ${index + 1}`;
    return {
      title,
      priority: validTaskPriority(item?.priority),
      due_date: validDate(item?.due_date),
      checklist: checklistFromAi(item),
    };
  }).filter((task) => task.title);
}

function renderTaskDraftList(tasks = []) {
  if (!tasks.length) return `<div class="inline-alert" data-tone="warning">AI did not return any clear tasks. Use the text draft instead.</div>`;
  return `<div class="dashboard-list">${tasks.map((task) => `<article class="record-card">
    <div class="record-meta">${statusPill(task.priority || "Normal", task.priority === "Urgent" || task.priority === "High" ? "warning" : "info")}${task.due_date ? `<span>${dateLabel(task.due_date)}</span>` : ""}</div>
    <h3>${escapeHtml(task.title)}</h3>
    ${task.checklist.length ? `<p>${escapeHtml(task.checklist.join("; "))}</p>` : ""}
  </article>`).join("")}</div>`;
}

async function createAiTasks(tasks, projectId, status = "Open") {
  const { createTask } = await import("../api/tasksCalendar.js");
  for (const task of tasks) {
    await createTask({
      project_id: projectId,
      title: task.title,
      checklist: task.checklist.join("\n"),
      due_date: task.due_date,
      priority: task.priority,
      status,
    });
  }
}

async function createAddedWorkApproval(project, values) {
  const { createOffer } = await import("../api/offersContracts.js");
  const offer = await createOffer({
    project_id: project.id,
    customer_id: project.customer_id,
    title: values.title || `Added work - ${project.name}`,
    body: values.body,
    amount: values.amount,
    currency: "SEK",
    status: "Draft",
    ai_generated: true,
  });
  let emailSent = false;
  try {
    const { sendOfferEmail } = await import("../api/email.js");
    const email = await sendOfferEmail(offer.id);
    emailSent = Boolean(email?.sent);
    if (emailSent) {
      const { updateOffer } = await import("../api/offersContracts.js");
      await updateOffer(offer.id, { status: "Sent" });
      offer.status = "Sent";
    }
  } catch (error) {
    console.warn("Added-work approval email could not be sent", error);
  }
  return { offer, emailSent };
}

function openTaskPlanDraft(output = {}) {
  const project = selectedProjectWorkspace?.project || {};
  const tasks = tasksFromAi(output);
  showModal(output.title || "Task list draft", `<div class="form-grid">
    ${output.summary ? `<p>${escapeHtml(output.summary)}</p>` : ""}
    ${renderTaskDraftList(tasks)}
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-modal-close>Close</button>
      ${button("Create Tasks", { icon: "tasks", disabled: !tasks.length, data: 'data-create-ai-tasks="true"' })}
    </div>
    <div id="project-ai-task-message"></div>
  </div>`);
  document.querySelector("[data-create-ai-tasks]")?.addEventListener("click", async (event) => {
    const trigger = event.currentTarget;
    setBusy(trigger, true, "Creating...");
    try {
      await createAiTasks(tasks, project.id);
      closeModal();
      toast(`${tasks.length} task${tasks.length === 1 ? "" : "s"} created.`);
      await loadProjectDetail(project.id);
    } catch (error) {
      document.getElementById("project-ai-task-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(trigger, false);
    }
  });
}

function openAddedWorkDraft(output = {}, input = {}) {
  const tasks = tasksFromAi(output);
  const initialAmount = input.amount || output.amount || "";
  showModal(output.title || "Added work draft", `<form id="project-added-work-form" class="form-grid">
    <div class="inline-alert" data-tone="info">No added cost: post as a customer update. Added cost above 0: send customer approval first, then create an agreement for signature after approval.</div>
    <div class="field"><label for="project-added-work-body">Amendment note</label><textarea id="project-added-work-body" name="body" required>${escapeHtml(aiOutputText(output))}</textarea></div>
    <div class="field"><label for="project-added-work-amount">Added cost, if any</label><small>Leave empty or 0 when this is only a project update. Enter a price when the customer must approve added cost before work continues.</small><input id="project-added-work-amount" name="amount" type="text" inputmode="numeric" pattern="[0-9 .,-]*" autocomplete="off" value="${escapeHtml(initialAmount)}"></div>
    ${tasks.length ? `<div><h3>Suggested tasks</h3>${renderTaskDraftList(tasks)}</div>` : ""}
    <label class="check-row"><input type="checkbox" name="create_tasks" value="true" ${tasks.length ? "checked" : "disabled"}> Create suggested tasks</label>
    <div id="project-added-work-message"></div>
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-modal-close>Close</button>
      ${button("Save added work", { type: "submit", icon: "message" })}
    </div>
  </form>`);
  document.getElementById("project-added-work-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const project = selectedProjectWorkspace?.project || {};
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true, "Posting...");
    try {
      const values = getFormData(event.currentTarget);
      if (!project.customer_id) throw new Error("This project needs a customer before posting customer updates.");
      const addedCostCents = amountToCents(values.amount);
      if (addedCostCents > 0) {
        const result = await createAddedWorkApproval(project, {
          title: output.title || `Added work - ${project.name}`,
          body: values.body,
          amount: values.amount,
        });
        if (values.create_tasks === "true") await createAiTasks(tasks, project.id, "Blocked");
        closeModal();
        toast(result.emailSent ? "Added-cost approval sent to the customer portal and emailed." : "Added-cost approval draft created, but email was not sent.", result.emailSent ? "success" : "error");
        await loadProjectDetail(project.id);
        return;
      }
      await createMessage({
        project_id: project.id,
        customer_id: project.customer_id,
        sender_role: "team",
        visibility: "Customer",
        body: values.body,
      });
      if (values.create_tasks === "true") await createAiTasks(tasks, project.id);
      closeModal();
      toast("Added work update posted.");
      await loadProjectDetail(project.id);
    } catch (error) {
      document.getElementById("project-added-work-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

function openCustomerUpdateDraft(output = {}) {
  const project = selectedProjectWorkspace?.project || {};
  showModal("Customer update draft", `<form id="project-ai-update-form" class="form-grid">
    <div class="field"><label for="project-ai-update-body">Message</label><textarea id="project-ai-update-body" name="body" required>${escapeHtml(aiOutputText(output))}</textarea></div>
    <div id="project-ai-update-message"></div>
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-modal-close>Close</button>
      ${button("Post Update", { type: "submit", icon: "message" })}
    </div>
  </form>`);
  document.getElementById("project-ai-update-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true, "Posting...");
    try {
      const values = getFormData(event.currentTarget);
      if (!project.customer_id) throw new Error("This project needs a customer before posting customer updates.");
      await createMessage({
        project_id: project.id,
        customer_id: project.customer_id,
        sender_role: "team",
        visibility: "Customer",
        body: values.body,
      });
      closeModal();
      toast("Customer update posted.");
      await loadProjectDetail(project.id);
    } catch (error) {
      document.getElementById("project-ai-update-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

function customerOptions(selected = "") {
  return `<option value="" ${selected ? "" : "selected"} disabled>Select customer</option>${customerCache.map((customer) => `<option value="${customer.id}" ${selected === customer.id ? "selected" : ""}>${escapeHtml(customer.name)}</option>`).join("")}`;
}

function dateValue(value) {
  return value ? String(value).slice(0, 10) : "";
}

function statusOptions(selected = "Planning") {
  return PROJECT_STATUSES.map((status) => `<option ${selected === status ? "selected" : ""}>${status}</option>`).join("");
}

function openProjectModal(project = null) {
  const isEdit = Boolean(project?.id);
  if (!customerCache.length && !project?.customer_id) {
    showModal("Create customer first", `<div class="form-grid">
      <p>Projects need a customer so agreements, payments, files, and portal access stay tied to the right person or company.</p>
      <div class="module-actions">
        <button class="button button--secondary" type="button" data-modal-close>Close</button>
        <a class="button button--soft" href="#/app/customers" data-modal-close><span>Open Customers</span></a>
      </div>
    </div>`);
    return;
  }
  const projectId = isEdit ? project.id : "";
  const selectedCustomer = project?.customer_id || defaultCustomerId(projectCache);
  showModal(isEdit ? "Edit project details" : "Add agreed project manually", `<form id="project-form" class="form-grid">
    <div class="inline-alert" data-tone="info">Use this only when the job is already agreed outside Craftvoya. New work should start in Project intake.</div>
    <div class="field"><label for="project-name">Project name</label><input id="project-name" name="name" value="${escapeHtml(project?.name || "")}" required></div>
    <div class="field"><label for="project-customer">Customer</label><select id="project-customer" name="customer_id" required>${customerOptions(selectedCustomer)}</select></div>
    <div class="field"><label for="project-address">Site address</label><input id="project-address" name="address" value="${escapeHtml(project?.address || "")}" required></div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="project-status">Status</label><select id="project-status" name="status">${statusOptions(project?.status || "Planning")}</select></div>
      <div class="field"><label for="project-budget">Agreed budget</label><input id="project-budget" name="budget" type="text" inputmode="numeric" pattern="[0-9 .,-]*" autocomplete="off" value="${project?.budget_cents ? Math.round(Number(project.budget_cents) / 100) : ""}" required></div>
    </div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="project-start">Start date</label><input id="project-start" name="start_date" type="date" value="${escapeHtml(dateValue(project?.start_date))}"></div>
      <div class="field"><label for="project-end">End date</label><input id="project-end" name="end_date" type="date" value="${escapeHtml(dateValue(project?.end_date))}"></div>
    </div>
    <div class="field"><label for="project-description">Work scope</label><textarea id="project-description" name="description" required>${escapeHtml(project?.description || "")}</textarea></div>
    <div id="project-form-message"></div>
    ${button(isEdit ? "Save Project" : "Add Agreed Project", { type: "submit", icon: isEdit ? "settings" : "plus" })}
  </form>`);
  document.getElementById("project-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      const values = getFormData(event.currentTarget);
      const savedProject = isEdit
        ? await updateProject(projectId, values)
        : await createProject(values);
      closeModal();
      toast(isEdit ? "Project updated." : "Project started.");
      await loadProjects();
      await loadProjectDetail(savedProject.id);
    } catch (error) {
      document.getElementById("project-form-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

export async function mountProjects(route) {
  if (!route?.query?.project) selectedProjectWorkspace = null;
  renderProjectActions();
  await loadProjects().catch((error) => {
    document.getElementById("project-module-body").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  });
  if (route?.query?.project) await loadProjectDetail(route.query.project);
  if (route?.query?.action === "new") openProjectModal();
}
