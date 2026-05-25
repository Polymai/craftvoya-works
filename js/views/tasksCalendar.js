import { createTask, listTasks, TASK_STATUSES, updateTask } from "../api/tasksCalendar.js";
import { listProjects } from "../api/projects.js";
import { applyScopeToProjects, applyScopeToRecords, defaultProjectId } from "../state/workScope.js";
import { button, closeModal, dateLabel, emptyState, escapeHtml, getFormData, loadingState, renderTable, setBusy, showModal, statusPill, toast } from "../ui/components.js";

const TASK_PRIORITIES = ["Low", "Normal", "High", "Urgent"];

let projects = [];
let visibleTasks = [];

export function renderTasksCalendar() {
  return `<section class="module">
    <header class="module-header">
      <div>
        <h1>Tasks</h1>
      </div>
    </header>
    <div class="module-actions module-actions--primary">
      ${button("New Task", { id: "task-new", icon: "plus" })}
    </div>
    <div id="task-list">${loadingState("Loading tasks...")}</div>
  </section>`;
}

function projectOptions(selected = "") {
  return `<option value="" ${selected ? "" : "selected"} disabled>Select project</option>${projects.map((project) => `<option value="${project.id}" ${selected === project.id ? "selected" : ""}>${escapeHtml(project.name)}</option>`).join("")}`;
}

function options(values, selected = "") {
  return values.map((value) => `<option value="${escapeHtml(value)}" ${selected === value ? "selected" : ""}>${escapeHtml(value)}</option>`).join("");
}

function checklistText(task = {}) {
  const checklist = Array.isArray(task.checklist) ? task.checklist : [];
  return checklist.map((item) => item?.label || "").filter(Boolean).join("\n");
}

function dateValue(value) {
  return value ? String(value).slice(0, 10) : "";
}

function renderTasks(tasks) {
  if (!tasks.length) return emptyState("No tasks yet", "Create checklists for site work, customer follow-up, and deadlines.");
  return renderTable([
    { label: "Task", render: (row) => `<strong>${escapeHtml(row.title)}</strong><br><small>${escapeHtml(row.projects?.name || "Missing project")}</small>` },
    { label: "Date", render: (row) => dateLabel(row.due_date) },
    { label: "Priority", render: (row) => escapeHtml(row.priority || "Normal") },
    { label: "Status", render: (row) => statusPill(row.status, row.status === "Done" ? "success" : row.status === "Blocked" ? "danger" : "info") },
    { label: "Action", render: (row) => `<div class="module-actions"><button class="button button--secondary" type="button" data-task-edit="${row.id}">Edit</button><button class="button button--soft" type="button" data-task-done="${row.id}" ${row.status === "Done" ? "disabled" : ""}>Done</button></div>` },
  ], tasks);
}

function bindTaskActions() {
  document.querySelectorAll("[data-task-edit]").forEach((element) => {
    element.addEventListener("click", () => {
      const task = visibleTasks.find((item) => item.id === element.dataset.taskEdit);
      if (task) openTaskModal(task);
    });
  });
  document.querySelectorAll("[data-task-done]").forEach((element) => {
    element.addEventListener("click", async () => {
      setBusy(element, true);
      try {
        await updateTask(element.dataset.taskDone, { status: "Done" });
        toast("Task completed.");
        await loadTasks();
      } catch (error) {
        toast(error.message, "danger");
      } finally {
        setBusy(element, false);
      }
    });
  });
}

async function loadTasks() {
  const allProjects = await listProjects();
  projects = applyScopeToProjects(allProjects);
  visibleTasks = applyScopeToRecords(await listTasks(), allProjects);
  document.getElementById("task-list").innerHTML = renderTasks(visibleTasks);
  bindTaskActions();
}

function bindProjectRequiredGate(formId, messageId, actionLabel) {
  const form = document.getElementById(formId);
  const message = document.getElementById(messageId);
  if (!form || !message) return null;
  const projectSelect = form.querySelector("[name='project_id']");
  const submitter = form.querySelector("button[type='submit']");
  const render = () => {
    const hasProject = Boolean(projectSelect?.value);
    message.innerHTML = hasProject
      ? `<div class="inline-alert" data-tone="success"><strong>Project selected.</strong> This task will stay inside the project workspace.</div>`
      : `<div class="inline-alert" data-tone="warning"><strong>Select a project before ${escapeHtml(actionLabel)}.</strong> Tasks are project work, not company-wide notes.</div>`;
    if (submitter) submitter.disabled = !hasProject;
    return hasProject;
  };
  projectSelect?.addEventListener("change", render);
  render();
  return { render };
}

function openTaskModal(task = null) {
  const isEdit = Boolean(task?.id);
  if (!projects.length && !task?.project_id) {
    showModal("Create project first", `<div class="form-grid">
      <div class="inline-alert" data-tone="warning">Tasks must belong to a project. Start from project intake, or add an agreed project before creating tasks.</div>
      <div class="module-actions">
        <button class="button button--secondary" type="button" data-modal-close>Close</button>
        <a class="button button--soft" href="#/app/leads?action=new" data-modal-close><span>Start project</span></a>
      </div>
    </div>`);
    return;
  }
  const selectedProject = task?.project_id || defaultProjectId(projects);
  showModal(isEdit ? "Edit task" : "New task", `<form id="task-form" class="form-grid">
    <div class="field"><label for="task-title">Title</label><input id="task-title" name="title" value="${escapeHtml(task?.title || "")}" required></div>
    <div class="field"><label for="task-project">Project</label><select id="task-project" name="project_id" required>${projectOptions(selectedProject)}</select></div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="task-due">Date</label><small>Add a date if this task needs to happen on a specific day.</small><input id="task-due" type="date" name="due_date" value="${escapeHtml(dateValue(task?.due_date))}"></div>
      <div class="field"><label for="task-status">Status</label><select id="task-status" name="status">${options(TASK_STATUSES, task?.status || "Open")}</select></div>
    </div>
    <div class="field"><label for="task-priority">Priority</label><select id="task-priority" name="priority">${options(TASK_PRIORITIES, task?.priority || "Normal")}</select></div>
    <div class="field"><label for="task-checklist">Checklist</label><textarea id="task-checklist" name="checklist" placeholder="One item per line">${escapeHtml(checklistText(task || {}))}</textarea></div>
    <div id="task-form-message"></div>
    ${button(isEdit ? "Save Task" : "Create Task", { type: "submit", icon: isEdit ? "settings" : "plus" })}
  </form>`);
  const projectGate = bindProjectRequiredGate("task-form", "task-form-message", isEdit ? "saving this task" : "creating a task");
  document.getElementById("task-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!projectGate?.render()) return;
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      const values = getFormData(event.currentTarget);
      if (isEdit) {
        await updateTask(task.id, values);
        toast("Task updated.");
      } else {
        await createTask(values);
        toast("Task created.");
      }
      closeModal();
      await loadTasks();
    } catch (error) {
      document.getElementById("task-form-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

export async function mountTasksCalendar(route) {
  document.getElementById("task-new")?.addEventListener("click", () => openTaskModal());
  await loadTasks().catch((error) => {
    document.getElementById("task-list").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  });
}
