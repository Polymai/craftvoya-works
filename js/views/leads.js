import { createCustomer, listCustomers, updateCustomer } from "../api/customers.js";
import { createLead, draftLeadFromIntake, LEAD_STATUSES, leadReadinessIssues, listLeads, updateLead } from "../api/leads.js";
import { listContracts, listOffers } from "../api/offersContracts.js";
import { listProjects } from "../api/projects.js";
import { navigate } from "../lib/router.js";
import { applyScopeToRecords, defaultCustomerId } from "../state/workScope.js";
import { button, closeModal, emptyState, escapeHtml, formatMoney, getFormData, loadingState, processLoader, setBusy, showModal, statusPill, toast, workflowRail } from "../ui/components.js";

let leadCache = [];
let projectCache = [];
let offerCache = [];
let contractCache = [];
let activeFilter = "All";
const FILTER_OPTIONS = ["All", ...LEAD_STATUSES];
const WORKFLOW_STEPS = ["Intake", "Agreement", "Signature", "Work"];

export function renderLeads() {
  return `<section class="module">
    <header class="module-header">
      <div>
        <h1>Project intake</h1>
      </div>
    </header>
    <div class="module-actions module-actions--primary">
      ${button("Start Project with AI", { id: "lead-ai-new", icon: "assistant" })}
      ${button("New Project Intake", { id: "lead-new", icon: "plus", variant: "secondary" })}
    </div>
    <div class="toolbar lead-toolbar">
      <select class="lead-filter-select" id="lead-filter-select" aria-label="Project intake status filter">
        ${FILTER_OPTIONS.map((status) => `<option value="${status}" ${status === activeFilter ? "selected" : ""}>${intakeStatusLabel(status)}</option>`).join("")}
      </select>
      <div class="segmented segmented--status" id="lead-filters">
        ${FILTER_OPTIONS.map((status) => `<button type="button" data-filter="${status}" class="${status === activeFilter ? "is-active" : ""}">${intakeStatusLabel(status)}</button>`).join("")}
      </div>
    </div>
    <div id="lead-board">${loadingState("Loading intake...")}</div>
  </section>`;
}

function tone(status) {
  if (status === "Converted") return "success";
  if (status === "Lost") return "danger";
  return "info";
}

function intakeStatusLabel(status) {
  if (status === "All") return "All stages";
  if (status === "Converted") return "Agreement";
  if (status === "New") return "Intake";
  return status;
}

function missingLeadCopy(lead, options = {}) {
  const issues = leadReadinessIssues(lead, options);
  return issues.length ? `Missing before agreement: ${issues.join(", ")}.` : "";
}

function renderLeadStatusSelect(lead) {
  return `<select id="status-${lead.id}" data-lead-status="${lead.id}">
    ${LEAD_STATUSES.map((candidate) => `<option value="${candidate}" ${candidate === lead.status ? "selected" : ""}>${escapeHtml(intakeStatusLabel(candidate))}</option>`).join("")}
  </select>`;
}

function renderLeadActionButtons(lead) {
  const project = activeProjectForLead(lead);
  const contract = contractForLead(lead);
  const offer = offerForLead(lead);
  const primaryAction = project
    ? `<a class="button button--soft" href="#/app/projects?project=${escapeHtml(project.id)}">Open project</a>`
    : contract
      ? `<a class="button button--soft" href="#/app/offers?contract=${escapeHtml(contract.id)}">Open agreement</a>`
    : offer
      ? `<a class="button button--soft" href="#/app/offers?offer=${escapeHtml(offer.id)}">Open agreement</a>`
    : lead.status === "Lost" || lead.status === "Converted"
      ? ""
      : `<button class="button button--soft" type="button" data-lead-offer="${lead.id}">Create agreement</button>`;
  return `<div class="module-actions">
    ${primaryAction}
    <button class="button button--secondary" type="button" data-lead-edit="${lead.id}">Edit</button>
  </div>`;
}

function projectForLead(lead) {
  return projectCache.find((project) => project.lead_id === lead.id);
}

function activeProjectForLead(lead) {
  return projectCache.find((project) => project.lead_id === lead.id && project.status !== "Waiting");
}

function offerForLead(lead) {
  return offerCache.find((offer) => offer.lead_id === lead.id);
}

function contractForLead(lead) {
  const offer = offerForLead(lead);
  const project = projectForLead(lead);
  return contractCache.find((contract) => contract.lead_id === lead.id || (offer?.id && contract.offer_id === offer.id) || (project?.id && contract.project_id === project.id));
}

function leadWorkflowState(lead = {}) {
  const issues = leadReadinessIssues(lead);
  const project = activeProjectForLead(lead);
  const contract = contractForLead(lead);
  const offer = offerForLead(lead);
  if (lead.status === "Lost") return { current: 0, tone: "danger", note: "Project intake is marked lost." };
  if (project || contract?.status === "Accepted") return { current: 3, tone: "success", note: "Agreement signed. Work can proceed in the project workspace." };
  if (contract?.status === "Sent") return { current: 2, tone: "info", note: "Agreement sent. Waiting for customer signature." };
  if (contract?.status === "Draft" || offer) return { current: 1, tone: "info", note: "Agreement draft exists. Review price, scope, and terms before sending." };
  if (issues.length) return { current: 0, tone: "warning", note: `Complete intake info before agreement: ${issues.join(", ")}.` };
  return { current: 0, tone: "info", note: "Project intake is ready. Create the agreement next." };
}

function renderLeadWorkflow(lead = {}) {
  const flow = leadWorkflowState(lead);
  return workflowRail(WORKFLOW_STEPS, flow.current, flow.note, { tone: flow.tone, label: "Project intake to work workflow", className: "workflow-rail--compact" });
}

function filteredLeads() {
  return activeFilter === "All" ? leadCache : leadCache.filter((lead) => lead.status === activeFilter);
}

function renderBoard() {
  const filtered = filteredLeads();
  if (!filtered.length) {
    document.getElementById("lead-board").innerHTML = emptyState("No project intake in this view", "Start a project with AI or change the status filter.");
    return;
  }
  const statuses = activeFilter === "All"
    ? LEAD_STATUSES.filter((status) => filtered.some((lead) => lead.status === status))
    : [activeFilter];
  const columns = statuses.map((status) => {
    const items = filtered.filter((lead) => lead.status === status);
    return `<section class="board-column">
      <header class="board-column__head"><span>${intakeStatusLabel(status)}</span><strong>${items.length}</strong></header>
      <div class="board-column__items">
        ${items.map((lead) => `<article class="record-card" data-lead-id="${lead.id}">
          <div class="record-meta">${statusPill(intakeStatusLabel(lead.status), tone(lead.status))}<span>${formatMoney(lead.budget_cents || 0, "SEK")}</span></div>
          <h3>${escapeHtml(lead.name)}</h3>
          ${renderLeadWorkflow(lead)}
          <p>${escapeHtml(lead.description || "No description yet.")}</p>
          ${missingLeadCopy(lead) ? `<div class="inline-alert" data-tone="warning">${escapeHtml(missingLeadCopy(lead))}</div>` : ""}
          <div class="field">
            <label for="status-${lead.id}">Stage</label>
            ${renderLeadStatusSelect(lead)}
          </div>
          ${renderLeadActionButtons(lead)}
        </article>`).join("") || `<div class="empty-state"><h3>No ${intakeStatusLabel(status).toLowerCase()} intake</h3><p>Move project intake here as the pipeline changes.</p></div>`}
      </div>
    </section>`;
  }).join("");
  document.getElementById("lead-board").innerHTML = `<div class="board">${columns}</div>`;
  bindLeadActions();
}

async function loadLeads() {
  document.getElementById("lead-board").innerHTML = loadingState("Loading intake...");
  const [leads, projects, offers, contracts] = await Promise.all([listLeads(), listProjects(), listOffers(), listContracts()]);
  projectCache = projects;
  offerCache = offers;
  contractCache = contracts;
  leadCache = applyScopeToRecords(leads, projects);
  renderBoard();
}

function bindLeadActions() {
  document.querySelectorAll("[data-lead-offer]").forEach((element) => {
    element.addEventListener("click", async () => {
      const lead = leadCache.find((item) => item.id === element.dataset.leadOffer);
      if (lead) await startOfferFromLead(lead, element);
    });
  });
  document.querySelectorAll("[data-lead-edit]").forEach((element) => {
    element.addEventListener("click", () => {
      const lead = leadCache.find((item) => item.id === element.dataset.leadEdit);
      if (lead) openLeadModal(lead);
    });
  });
  document.querySelectorAll("[data-lead-status]").forEach((select) => {
    select.addEventListener("change", async () => {
      try {
        await updateLead(select.dataset.leadStatus, { status: select.value });
        toast("Intake status updated.");
        await loadLeads();
      } catch (error) {
        toast(error.message, "error");
      }
    });
  });
}

function leadBudgetValue(lead = {}) {
  return lead.budget_cents ? Math.round(Number(lead.budget_cents) / 100) : "";
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizePhone(value) {
  return String(value || "").replace(/[^\d]/g, "");
}

function phoneVariants(value) {
  const digits = normalizePhone(value);
  if (digits.length < 7) return [];
  const variants = new Set([digits]);
  if (digits.startsWith("0046") && digits.length > 4) variants.add(`0${digits.slice(4)}`);
  if (digits.startsWith("46") && digits.length > 2) variants.add(`0${digits.slice(2)}`);
  if (digits.startsWith("0") && digits.length > 1) variants.add(`46${digits.slice(1)}`);
  return [...variants];
}

function phonesMatch(first, second) {
  const firstVariants = phoneVariants(first);
  const secondVariants = phoneVariants(second);
  return firstVariants.some((variant) => secondVariants.includes(variant));
}

function findMatchingCustomerForLead(lead, customers = []) {
  const leadEmail = normalizeEmail(lead.email);
  const leadPhone = phoneVariants(lead.phone);
  if (!leadEmail && !leadPhone.length) return null;
  return customers.find((customer) => {
    const customerEmail = normalizeEmail(customer.email);
    return (leadEmail && customerEmail && leadEmail === customerEmail) || phonesMatch(lead.phone, customer.phone);
  }) || null;
}

function renderDraftList(title, items = []) {
  if (!items.length) return "";
  return `<section class="ai-result__section">
    <strong>${escapeHtml(title)}</strong>
    <ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
  </section>`;
}

function intakeIssuesFromForm(form, context = {}) {
  const values = getFormData(form);
  return leadReadinessIssues({
    ...context,
    name: values.name,
    email: values.email,
    phone: values.phone,
    address: values.address,
    description: values.description,
    customer_id: values.customer_id,
  });
}

function renderIntakeStopper(issues = [], actionLabel = "creating intake") {
  if (!issues.length) {
    return `<div class="inline-alert" data-tone="success"><strong>Ready for intake.</strong> The core details are complete. Agreement price and terms are handled in the next step.</div>`;
  }
  return `<div class="inline-alert" data-tone="warning"><strong>Complete before ${escapeHtml(actionLabel)}:</strong> ${escapeHtml(issues.join(", "))}.</div>`;
}

function bindIntakeStopper(formId, targetId, options = {}) {
  const form = document.getElementById(formId);
  const target = document.getElementById(targetId);
  if (!form || !target) return null;
  const submitter = form.querySelector("button[type='submit']");
  const render = () => {
    const issues = intakeIssuesFromForm(form, options.context || {});
    target.innerHTML = renderIntakeStopper(issues, options.actionLabel || "creating intake");
    if (submitter) submitter.disabled = Boolean(issues.length);
    return issues;
  };
  form.addEventListener("input", render);
  form.addEventListener("change", render);
  render();
  return { render };
}

function openAiLeadModal() {
  showModal("Start project with AI", `<form id="lead-ai-form" class="form-grid">
    <div class="field">
      <label for="lead-ai-name">Project name</label>
      <small id="lead-ai-name-help">Use a clear customer or scope label. This becomes the default agreement and project name later.</small>
      <input id="lead-ai-name" name="lead_name" required aria-describedby="lead-ai-name-help" placeholder="Adam - kitchen renovation">
    </div>
    <div class="field">
      <label for="lead-ai-intake">Project intake</label>
      <small id="lead-ai-intake-help">Paste customer message, call notes, address, timeline, budget signal, and constraints.</small>
      <textarea id="lead-ai-intake" name="intake" required aria-describedby="lead-ai-intake-help" placeholder="Paste customer notes here."></textarea>
    </div>
    <div id="lead-ai-message"></div>
    ${button("Generate Intake Draft", { type: "submit", icon: "assistant" })}
  </form>`);
  document.getElementById("lead-ai-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    const message = document.getElementById("lead-ai-message");
    setBusy(submitter, true, "Generating...");
    try {
      if (message) message.innerHTML = processLoader("AI is reading the project notes...");
      const values = getFormData(event.currentTarget);
      const leadName = String(values.lead_name || "").trim();
      const intake = [`Project name: ${leadName}`, values.intake].filter(Boolean).join("\n\n");
      const result = await draftLeadFromIntake(intake);
      openLeadDraftReviewModal({ ...result.draft, name: leadName || result.draft.name });
    } catch (error) {
      if (message) message.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

function openLeadDraftReviewModal(draft) {
  const customerId = defaultCustomerId();
  const notes = [renderDraftList("Missing info", draft.missing_info), renderDraftList("Next action", draft.next_action)].filter(Boolean).join("");
  showModal("Review project intake", `<form id="lead-ai-review-form" class="form-grid">
    ${renderLeadWorkflow(draft)}
    <input type="hidden" name="customer_id" value="${escapeHtml(customerId)}">
    <input type="hidden" name="source" value="${escapeHtml(draft.source || "AI intake")}">
    <div id="lead-ai-review-stopper" aria-live="polite"></div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="lead-draft-name">Project name</label><input id="lead-draft-name" name="name" value="${escapeHtml(draft.name || "")}" required></div>
      <div class="field"><label for="lead-draft-phone">Customer phone</label><input id="lead-draft-phone" name="phone" value="${escapeHtml(draft.phone || "")}"></div>
    </div>
    <div class="field"><label for="lead-draft-email">Customer email</label><input id="lead-draft-email" type="email" name="email" value="${escapeHtml(draft.email || "")}"></div>
    <div class="field"><label for="lead-draft-address">Site address</label><input id="lead-draft-address" name="address" value="${escapeHtml(draft.address || "")}" required></div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="lead-draft-budget">Budget signal (optional)</label><input id="lead-draft-budget" name="budget" type="text" inputmode="numeric" pattern="[0-9 .,-]*" autocomplete="off" value="${escapeHtml(draft.budget || "")}"></div>
      <div class="field"><label for="lead-draft-status">Stage</label><select id="lead-draft-status" name="status">${LEAD_STATUSES.map((status) => `<option value="${escapeHtml(status)}" ${status === (draft.status || "New") ? "selected" : ""}>${escapeHtml(intakeStatusLabel(status))}</option>`).join("")}</select></div>
    </div>
    <div class="field"><label for="lead-draft-description">Work scope</label><textarea id="lead-draft-description" name="description" required>${escapeHtml(draft.description || "")}</textarea></div>
    ${notes ? `<div class="ai-result">${notes}</div>` : ""}
    <div id="lead-ai-review-message"></div>
    ${button("Create Intake", { type: "submit", icon: "plus" })}
  </form>`);
  const stopper = bindIntakeStopper("lead-ai-review-form", "lead-ai-review-stopper", { actionLabel: "creating intake", context: draft });
  document.getElementById("lead-ai-review-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const issues = stopper?.render() || intakeIssuesFromForm(event.currentTarget, draft);
    if (issues.length) {
      document.getElementById("lead-ai-review-message").innerHTML = `<div class="inline-alert" data-tone="warning">Add ${escapeHtml(issues.join(", "))} before creating this intake.</div>`;
      return;
    }
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true, "Creating...");
    try {
      await createLead(getFormData(event.currentTarget));
      closeModal();
      toast("Project intake created.");
      await loadLeads();
    } catch (error) {
      document.getElementById("lead-ai-review-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

async function ensureCustomerForLead(lead) {
  let customerId = lead.customer_id || "";
  let matchedCustomer = null;
  let customer = null;
  let createdCustomer = false;
  const allCustomers = await listCustomers();
  if (!customerId) {
    matchedCustomer = findMatchingCustomerForLead(lead, allCustomers);
    customerId = matchedCustomer?.id || "";
    customer = matchedCustomer || null;
  } else {
    customer = allCustomers.find((item) => item.id === customerId) || null;
  }
  if (!customerId) {
    customer = await createCustomer({
      name: lead.name || "Project customer",
      email: lead.email || "",
      phone: lead.phone || "",
      address: lead.address || "",
      notes: `Created from project intake: ${lead.description || lead.name || "Project intake"}`,
      status: "Active",
      tags: "project-intake",
    });
    customerId = customer.id;
    createdCustomer = true;
  }
  if (customer?.id) {
    const patch = {};
    if (lead.email && !customer.email) patch.email = lead.email;
    if (lead.phone && !customer.phone) patch.phone = lead.phone;
    if (lead.address && !customer.address) patch.address = lead.address;
    if (Object.keys(patch).length) {
      customer = await updateCustomer(customer.id, patch);
    }
  }
  if (customerId !== lead.customer_id) {
    await updateLead(lead.id, { customer_id: customerId });
  }
  return { customerId, customer, matchedCustomer, createdCustomer };
}

function openLeadRequiredModal(lead, issues) {
  showModal("Complete intake first", `<div class="form-grid">
    <div class="inline-alert" data-tone="warning">An agreement needs complete project and customer information before it can be drafted.</div>
    <ul>${issues.map((issue) => `<li>${escapeHtml(issue)}</li>`).join("")}</ul>
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-modal-close>Close</button>
      <button class="button button--soft" type="button" id="lead-required-edit">Edit intake</button>
    </div>
  </div>`);
  document.getElementById("lead-required-edit")?.addEventListener("click", () => {
    closeModal();
    openLeadModal(lead);
  });
}

async function startOfferFromLead(lead, trigger = null) {
  const project = activeProjectForLead(lead);
  if (project) {
    navigate(`/app/projects?project=${project.id}`);
    return;
  }
  const contract = contractForLead(lead);
  if (contract) {
    navigate(`/app/offers?contract=${contract.id}`);
    return;
  }
  const offer = offerForLead(lead);
  if (offer) {
    navigate(`/app/offers?offer=${offer.id}`);
    return;
  }
  setBusy(trigger, true, "Preparing...");
  try {
    const baseIssues = leadReadinessIssues(lead);
    if (baseIssues.length) {
      openLeadRequiredModal(lead, baseIssues);
      return;
    }
    const result = await ensureCustomerForLead(lead);
    const email = result.customer?.email || lead.customers?.email || lead.email || "";
    if (!email) {
      openLeadRequiredModal({ ...lead, customer_id: result.customerId }, ["customer email"]);
      return;
    }
    toast(result.matchedCustomer ? "Existing customer linked." : result.createdCustomer ? "Customer created from intake." : "Project intake ready for agreement.");
    navigate(`/app/offers?lead=${lead.id}&action=new`);
  } catch (error) {
    toast(error.message, "error");
  } finally {
    setBusy(trigger, false);
  }
}

function openLeadModal(lead = null) {
  const isEdit = Boolean(lead?.id);
  const customerId = lead?.customer_id || defaultCustomerId();
  showModal(isEdit ? "Edit project intake" : "New project intake", `<form id="lead-form" class="form-grid">
    ${renderLeadWorkflow(lead || {})}
    <input type="hidden" name="customer_id" value="${escapeHtml(customerId)}">
    <div id="lead-form-stopper" aria-live="polite"></div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="lead-name">Project name</label><input id="lead-name" name="name" value="${escapeHtml(lead?.name || "")}" required></div>
      <div class="field"><label for="lead-phone">Customer phone</label><input id="lead-phone" name="phone" value="${escapeHtml(lead?.phone || "")}"></div>
    </div>
    <div class="field"><label for="lead-email">Customer email</label><input id="lead-email" type="email" name="email" value="${escapeHtml(lead?.email || "")}"></div>
    <div class="field"><label for="lead-address">Site address</label><input id="lead-address" name="address" value="${escapeHtml(lead?.address || "")}" required></div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="lead-budget">Budget signal (optional)</label><input id="lead-budget" name="budget" type="text" inputmode="numeric" pattern="[0-9 .,-]*" autocomplete="off" value="${lead?.budget_cents ? Math.round(Number(lead.budget_cents) / 100) : ""}"></div>
      <div class="field"><label for="lead-status">Stage</label><select id="lead-status" name="status">${LEAD_STATUSES.map((status) => `<option value="${escapeHtml(status)}" ${status === (lead?.status || "New") ? "selected" : ""}>${escapeHtml(intakeStatusLabel(status))}</option>`).join("")}</select></div>
    </div>
    <div class="field"><label for="lead-description">Work scope</label><textarea id="lead-description" name="description" required>${escapeHtml(lead?.description || "")}</textarea></div>
    <div id="lead-form-message"></div>
    ${button(isEdit ? "Save Intake" : "Create Intake", { type: "submit", icon: isEdit ? "settings" : "plus" })}
  </form>`);
  const stopper = bindIntakeStopper("lead-form", "lead-form-stopper", { actionLabel: isEdit ? "saving intake" : "creating intake", context: lead || {} });
  document.getElementById("lead-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const issues = stopper?.render() || intakeIssuesFromForm(event.currentTarget, lead || {});
    if (issues.length) {
      document.getElementById("lead-form-message").innerHTML = `<div class="inline-alert" data-tone="warning">Add ${escapeHtml(issues.join(", "))} before saving this intake.</div>`;
      return;
    }
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      const values = getFormData(event.currentTarget);
      await (isEdit ? updateLead(lead.id, values) : createLead(values));
      closeModal();
      toast(isEdit ? "Project intake updated." : "Project intake created.");
      await loadLeads();
    } catch (error) {
      document.getElementById("lead-form-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

function syncLeadFilterControls() {
  document.getElementById("lead-filter-select")?.querySelectorAll("option").forEach((option) => {
    option.selected = option.value === activeFilter;
  });
  document.querySelectorAll("#lead-filters [data-filter]").forEach((buttonElement) => {
    buttonElement.classList.toggle("is-active", buttonElement.dataset.filter === activeFilter);
  });
}

function setLeadFilter(filter) {
  activeFilter = FILTER_OPTIONS.includes(filter) ? filter : "All";
  syncLeadFilterControls();
  renderBoard();
}

function handleLeadRouteAction(route) {
  if (route?.query?.action === "ai") {
    openAiLeadModal();
    return;
  }
  if (route?.query?.action === "new") {
    openLeadModal();
    return;
  }
  const convertId = route?.query?.convert;
  if (!convertId) return;
  const lead = leadCache.find((item) => item.id === convertId);
  if (!lead) return;
  startOfferFromLead(lead);
}

export async function mountLeads(route) {
  document.getElementById("lead-ai-new")?.addEventListener("click", openAiLeadModal);
  document.getElementById("lead-new")?.addEventListener("click", () => openLeadModal());
  document.getElementById("lead-filter-select")?.addEventListener("change", (event) => {
    setLeadFilter(event.currentTarget.value);
  });
  document.querySelectorAll("#lead-filters [data-filter]").forEach((buttonElement) => {
    buttonElement.addEventListener("click", () => {
      setLeadFilter(buttonElement.dataset.filter);
    });
  });
  await loadLeads().catch((error) => {
    document.getElementById("lead-board").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  });
  handleLeadRouteAction(route);
}
