import { navigate } from "../lib/router.js";
import { listLeads } from "../api/leads.js";
import { listProjects } from "../api/projects.js";
import { listPayments } from "../api/payments.js";
import { getSignedFileUrl, listFiles } from "../api/files.js";
import { listTasks } from "../api/tasksCalendar.js";
import { listMessages } from "../api/messages.js";
import { listContracts, listOffers } from "../api/offersContracts.js";
import { applyScopeToProjects, applyScopeToRecords } from "../state/workScope.js";
import { dateLabel, emptyState, escapeHtml, formatMoney, icon, loadingState, statusPill } from "../ui/components.js";

function timeValue(value) {
  const time = value ? new Date(value).getTime() : 0;
  return Number.isNaN(time) ? 0 : time;
}

function todayStart() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
}

function todayEnd() {
  return todayStart() + 24 * 60 * 60 * 1000 - 1;
}

function isOpenTask(task) {
  const status = String(task?.status || "").toLowerCase();
  return status !== "done" && status !== "completed";
}

function isTodayTask(task) {
  const due = timeValue(task?.due_date);
  return isOpenTask(task) && due > 0 && due <= todayEnd();
}

function isOverdue(task) {
  const due = timeValue(task?.due_date);
  return isOpenTask(task) && due > 0 && due < todayStart();
}

function isPendingPayment(payment) {
  const status = String(payment?.status || "").toLowerCase();
  return status !== "paid" && status !== "cancelled";
}

function isImageFile(file) {
  const type = String(file?.file_type || "").toLowerCase();
  const path = String(file?.storage_path || "").toLowerCase();
  return type.startsWith("image/") || /\.(png|jpe?g|webp|gif|avif)$/i.test(path);
}

function projectCustomerName(project) {
  return project?.customers?.name || project?.customer_name || project?.customer || "";
}

function projectLabel(record) {
  return record?.projects?.name || record?.project?.name || record?.project_name || record?.title || "Project";
}

function projectRoute(project) {
  return project?.id ? `/app/projects?project=${project.id}` : "/app/projects";
}

function taskRoute(task) {
  return task?.project_id ? `/app/tasks?project=${task.project_id}` : "/app/tasks";
}

function routeButton(label, route, variant = "secondary") {
  return `<button class="button button--${variant}" type="button" data-dashboard-route="${escapeHtml(route)}">${label}</button>`;
}

function compactEmpty(title, message, actionHtml = "") {
  return `<section class="dashboard-compact-empty"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(message)}</p>${actionHtml}</section>`;
}

function offerForLead(lead, offers) {
  return offers.find((offer) => offer.lead_id === lead.id) || null;
}

function readyLeads(leads, offers) {
  return leads.filter((lead) => lead.status === "New" && !offerForLead(lead, offers));
}

function hasAcceptedAgreement(project) {
  return Array.isArray(project.contracts) && project.contracts.some((contract) => contract.status === "Accepted");
}

function activeProjectSort(left, right) {
  const priority = { Active: 0, Planning: 1, Waiting: 2 };
  const leftPriority = priority[left.status] ?? 5;
  const rightPriority = priority[right.status] ?? 5;
  if (leftPriority !== rightPriority) return leftPriority - rightPriority;
  return timeValue(right.updated_at || right.created_at) - timeValue(left.updated_at || left.created_at);
}

function latestActivityForProject(project, messages, offers, tasks) {
  const related = [
    ...messages.filter((message) => message.project_id === project.id).map((message) => ({ type: "Message", label: message.body, at: message.created_at })),
    ...offers.filter((offer) => offer.project_id === project.id).map((offer) => ({ type: "Change approval", label: offer.status, at: offer.updated_at || offer.created_at })),
    ...tasks.filter((task) => task.project_id === project.id).map((task) => ({ type: "Task", label: task.title, at: task.updated_at || task.created_at })),
  ].sort((left, right) => timeValue(right.at) - timeValue(left.at));
  return related[0];
}

function projectImage(project, imageFiles) {
  const file = imageFiles.find((item) => item.project_id === project.id);
  if (!file) {
    return "";
  }
  return `<div class="dashboard-project-card__image" data-dashboard-image-path="${escapeHtml(file.storage_path)}" data-dashboard-image-bucket="${escapeHtml(file.storage_bucket || "")}" aria-hidden="true"></div>`;
}

function projectMeta(project, tasks, offers, contracts) {
  const dueTasks = tasks.filter((task) => task.project_id === project.id && isTodayTask(task)).length;
  const sentOffers = offers.filter((offer) => offer.project_id === project.id && offer.status === "Sent").length;
  const sentContracts = contracts.filter((contract) => contract.project_id === project.id && contract.status === "Sent").length;
  const parts = [];
  if (dueTasks) parts.push(`${dueTasks} task${dueTasks === 1 ? "" : "s"} today`);
  if (sentOffers) parts.push(`${sentOffers} change approval waiting`);
  if (sentContracts) parts.push(`${sentContracts} signature waiting`);
  return parts.join(" / ");
}

function renderProjects(projects, messages, offers, contracts, tasks, imageFiles) {
  if (!projects.length) {
    return emptyState(
      "No active work",
      "Signed projects appear here. Start new work in Project intake, then send the agreement for signature."
    );
  }

  return `
    <div class="dashboard-project-list dashboard-project-list--primary">
      ${projects.slice(0, 6).map((project) => {
        const latest = latestActivityForProject(project, messages, offers, tasks);
        const customer = projectCustomerName(project);
        const detail = [customer, project.address].filter(Boolean).join(" - ") || project.description || "No details yet.";
        const meta = projectMeta(project, tasks, offers, contracts);
        const imageHtml = projectImage(project, imageFiles);
        return `
          <article class="dashboard-project-card dashboard-project-card--primary ${imageHtml ? "" : "dashboard-project-card--no-image"}">
            ${imageHtml}
            <div class="dashboard-project-card__main">
              <div class="dashboard-project-card__head">
                ${statusPill(project.status || "Planning")}
                ${project.budget_cents ? `<span>${formatMoney(project.budget_cents)}</span>` : ""}
              </div>
              <h3>${escapeHtml(project.name || "Project")}</h3>
              <p>${escapeHtml(detail)}</p>
              ${meta ? `<small>${escapeHtml(meta)}</small>` : latest ? `<small>${escapeHtml(latest.type)}: ${escapeHtml(latest.label || "Updated")}</small>` : ""}
            </div>
            <div class="dashboard-project-card__actions">
              ${routeButton("Open project", projectRoute(project), "secondary")}
              ${routeButton("Tasks", `/app/tasks?project=${project.id}`, "soft")}
            </div>
          </article>
        `;
      }).join("")}
    </div>
  `;
}

function renderLeadFlow(leads, offers) {
  const items = readyLeads(leads, offers).slice(0, 4);
  return `
    <div class="dashboard-lead-flow">
      <div class="dashboard-flow-actions">
        ${routeButton(`${icon("assistant")} Start project with AI`, "/app/leads?action=ai", "secondary")}
        ${routeButton(`${icon("leads")} Open intake`, "/app/leads", "soft")}
      </div>
      ${items.length ? `
        <div class="dashboard-compact-list">
          ${items.map((lead) => `
            <article class="dashboard-compact-item">
              <div>
                <span>Intake ready</span>
                <strong>${escapeHtml(lead.name || "Project intake")}</strong>
                <p>${escapeHtml(lead.description || lead.address || "Review the intake and create the agreement.")}</p>
              </div>
              ${routeButton("Create agreement", `/app/leads?convert=${lead.id}`, "secondary")}
            </article>
          `).join("")}
        </div>
      ` : compactEmpty("No project intake waiting", "New project requests that need an agreement will appear here.")}
    </div>
  `;
}

function buildAttention({ tasks, payments, messages, offers, contracts }) {
  const attention = [];

  tasks.filter(isOverdue).slice(0, 3).forEach((task) => {
    attention.push({
      tone: "danger",
      eyebrow: "Overdue task",
      title: task.title || "Task",
      detail: `${projectLabel(task)} - ${dateLabel(task.due_date)}`,
      route: taskRoute(task),
      action: "Open",
    });
  });

  messages.filter((message) => message.sender_role === "customer").slice(0, 3).forEach((message) => {
    attention.push({
      eyebrow: "Customer reply",
      title: projectLabel(message),
      detail: message.body || "Customer replied",
      route: "/app/messages",
      action: "Reply",
    });
  });

  offers.filter((offer) => offer.status === "Sent").slice(0, 2).forEach((offer) => {
    attention.push({
      eyebrow: "Change approval",
      title: offer.title || "Approval sent",
      detail: projectLabel(offer),
      route: "/app/offers",
      action: "Open",
    });
  });

  contracts.filter((contract) => contract.status === "Sent").slice(0, 2).forEach((contract) => {
    attention.push({
      eyebrow: "Signature waiting",
      title: contract.title || "Agreement sent",
      detail: projectLabel(contract),
      route: "/app/offers",
      action: "Open",
    });
  });

  payments.filter(isPendingPayment).slice(0, 2).forEach((payment) => {
    attention.push({
      tone: payment.due_date && timeValue(payment.due_date) < todayStart() ? "danger" : "warning",
      eyebrow: "Payment",
      title: formatMoney(payment.amount_cents || 0, payment.currency || "SEK"),
      detail: `${projectLabel(payment)}${payment.due_date ? ` - ${dateLabel(payment.due_date)}` : ""}`,
      route: "/app/payments",
      action: "Review",
    });
  });

  return attention;
}

function actionItem({ tone = "neutral", eyebrow, title, detail, route, action = "Open" }) {
  return `
    <article class="dashboard-action-item dashboard-action-item--${tone}">
      <div>
        <span>${escapeHtml(eyebrow)}</span>
        <strong>${escapeHtml(title)}</strong>
        ${detail ? `<p>${escapeHtml(detail)}</p>` : ""}
      </div>
      ${route ? routeButton(action, route, tone === "danger" ? "danger" : "secondary") : ""}
    </article>
  `;
}

function renderAttention(items) {
  if (!items.length) {
    return compactEmpty("Nothing urgent", "Customer replies, overdue tasks, agreement signatures, change approvals, and unpaid requests will appear here.");
  }

  return `
    <div class="dashboard-action-list">
      ${items.slice(0, 5).map(actionItem).join("")}
      ${items.length > 5 ? `<p class="dashboard-action-more">+ ${items.length - 5} more items</p>` : ""}
    </div>
  `;
}

function renderTodayTasks(tasks, projects) {
  const todayTasks = tasks
    .filter(isTodayTask)
    .sort((left, right) => timeValue(left.due_date) - timeValue(right.due_date));

  if (!todayTasks.length) {
    return compactEmpty("No dated tasks today", "Most work should live inside the project. Add dates only when something must happen today.");
  }

  return `
    <div class="dashboard-compact-list">
      ${todayTasks.slice(0, 5).map((task) => {
        const project = projects.find((item) => item.id === task.project_id) || task.projects || {};
        return `
          <article class="dashboard-compact-item ${isOverdue(task) ? "dashboard-compact-item--danger" : ""}">
            <div>
              <span>${isOverdue(task) ? "Overdue" : "Today"}</span>
              <strong>${escapeHtml(task.title || "Task")}</strong>
              <p>${escapeHtml(project.name || projectLabel(task))}</p>
            </div>
            ${routeButton("Open", taskRoute(task), "secondary")}
          </article>
        `;
      }).join("")}
    </div>
  `;
}

async function hydrateDashboardImages() {
  const targets = Array.from(document.querySelectorAll("[data-dashboard-image-path]"));
  await Promise.all(targets.map(async (target) => {
    const path = target.dataset.dashboardImagePath;
    if (!path) return;
    const url = await getSignedFileUrl({
      storage_path: path,
      storage_bucket: target.dataset.dashboardImageBucket || undefined,
    });
    if (url) target.style.backgroundImage = `url("${url}")`;
  }));
}

function bindDashboardRoutes() {
  document.querySelectorAll("[data-dashboard-route]").forEach((element) => {
    if (element.dataset.dashboardBound === "true") return;
    element.dataset.dashboardBound = "true";
    element.addEventListener("click", () => navigate(element.dataset.dashboardRoute));
  });
}

export function renderDashboard() {
  return `
    <section class="module dashboard-module dashboard-module--start">
      <article class="card dashboard-panel dashboard-panel--primary">
        <div class="card__body">
          <div class="dashboard-panel__head">
            <div>
              <h2>Current work</h2>
            </div>
          </div>
          <div id="dashboard-projects">${loadingState("Loading projects...")}</div>
        </div>
      </article>

      <div class="dashboard-layout dashboard-layout--support">
        <article class="card dashboard-panel">
          <div class="card__body">
            <div class="dashboard-panel__head">
              <div>
                <h2>Project intake</h2>
              </div>
            </div>
            <div id="dashboard-leads">${loadingState("Loading intake...")}</div>
          </div>
        </article>

        <article class="card dashboard-panel">
          <div class="card__body">
            <div class="dashboard-panel__head">
              <div>
                <h2>Needs attention</h2>
              </div>
            </div>
            <div id="dashboard-attention">${loadingState("Loading attention...")}</div>
          </div>
        </article>
      </div>

      <article class="card dashboard-panel dashboard-panel--quiet">
        <div class="card__body">
          <div class="dashboard-panel__head">
            <div>
              <h2>Today</h2>
            </div>
            ${routeButton("Open tasks", "/app/tasks", "soft")}
          </div>
          <div id="dashboard-tasks">${loadingState("Loading tasks...")}</div>
        </div>
      </article>
    </section>
  `;
}

export async function mountDashboard() {
  bindDashboardRoutes();

  try {
    const [leads, projects, payments, files, tasks, messages, offers, contracts] = await Promise.all([
      listLeads(),
      listProjects(),
      listPayments(),
      listFiles(),
      listTasks(),
      listMessages(),
      listOffers(),
      listContracts(),
    ]);

    const scopedProjects = applyScopeToProjects(projects);
    const scopedProjectIds = new Set(scopedProjects.map((project) => project.id));
    const scopedLeads = applyScopeToRecords(leads, scopedProjects);
    const scopedPayments = applyScopeToRecords(payments, scopedProjects);
    const scopedFiles = applyScopeToRecords(files, scopedProjects);
    const scopedTasks = applyScopeToRecords(tasks, scopedProjects);
    const scopedMessages = applyScopeToRecords(messages, scopedProjects);
    const scopedOffers = applyScopeToRecords(offers, scopedProjects);
    const scopedContracts = applyScopeToRecords(contracts, scopedProjects);
    const activeProjects = scopedProjects
      .filter((project) => ["Planning", "Active", "Waiting"].includes(project.status))
      .filter((project) => project.status !== "Waiting" || hasAcceptedAgreement(project))
      .sort(activeProjectSort);
    const imageFiles = scopedFiles.filter((file) => scopedProjectIds.has(file.project_id) && isImageFile(file));
    const attention = buildAttention({
      tasks: scopedTasks,
      payments: scopedPayments,
      messages: scopedMessages,
      offers: scopedOffers,
      contracts: scopedContracts,
    });

    document.querySelector("#dashboard-projects").innerHTML = renderProjects(activeProjects, scopedMessages, scopedOffers, scopedContracts, scopedTasks, imageFiles);
    document.querySelector("#dashboard-leads").innerHTML = renderLeadFlow(scopedLeads, scopedOffers);
    document.querySelector("#dashboard-attention").innerHTML = renderAttention(attention);
    document.querySelector("#dashboard-tasks").innerHTML = renderTodayTasks(scopedTasks, scopedProjects);

    bindDashboardRoutes();
    await hydrateDashboardImages();
  } catch (error) {
    console.error(error);
    const message = error.message || "Try again in a moment.";
    ["#dashboard-projects", "#dashboard-leads", "#dashboard-attention", "#dashboard-tasks"].forEach((selector) => {
      const target = document.querySelector(selector);
      if (target) target.innerHTML = emptyState("Start could not load", message);
    });
  }
}
