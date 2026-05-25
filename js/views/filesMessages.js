import { listProjects } from "../api/projects.js";
import { listFiles, uploadWorkspaceFile, getSignedFileUrl } from "../api/files.js";
import { createMessage, listMessages } from "../api/messages.js";
import { applyScopeToProjects, applyScopeToRecords, defaultCustomerId, defaultProjectId } from "../state/workScope.js";
import { getSessionState } from "../state/session.js";
import { button, closeModal, dateLabel, emptyState, escapeHtml, getFormData, loadingState, renderTable, setBusy, showModal, statusPill, toast } from "../ui/components.js";

let projects = [];

export function renderFilesMessages(route) {
  const activeTab = route.module === "messages" ? "messages" : "files";
  const isMessages = activeTab === "messages";
  return `<section class="module">
    <header class="module-header">
      <div>
        <h1>${isMessages ? "Messages" : "Files"}</h1>
      </div>
    </header>
    <div class="module-actions module-actions--primary">
      ${isMessages
        ? button("New Message", { id: "message-new", icon: "message" })
        : button("Upload File", { id: "file-upload", icon: "upload" })}
    </div>
    <div id="files-messages-list">${loadingState(isMessages ? "Loading messages..." : "Loading files...")}</div>
  </section>`;
}

function projectOptions(selected = "") {
  return `<option value="" ${selected ? "" : "selected"} disabled>Select project</option>${projects.map((project) => `<option value="${project.id}" ${selected === project.id ? "selected" : ""}>${escapeHtml(project.name)}</option>`).join("")}`;
}

function projectFor(record) {
  return projects.find((project) => project.id === record.project_id) || null;
}

function projectName(record) {
  return record.projects?.name || projectFor(record)?.name || "Missing project";
}

function customerName(record) {
  return record.customers?.name || projectFor(record)?.customers?.name || (record.customer_id ? "Linked customer" : "No customer linked");
}

function currentUserName() {
  const state = getSessionState();
  return state.profile?.full_name || state.user?.email || "You";
}

function companyName() {
  const state = getSessionState();
  return state.workspace?.name || state.profile?.company_name || "Team";
}

function actorName(record, fallback = "Team") {
  const state = getSessionState();
  if (record.sender_role === "customer") {
    if (record.sender_user_id && record.sender_user_id === state.user?.id) return `${companyName()} to customer`;
    return customerName(record).replace("No customer linked", "Customer");
  }
  if (record.visibility === "Customer") return `${companyName()} to customer`;
  if (record.sender_user_id && record.sender_user_id === state.user?.id) return currentUserName();
  return fallback;
}

function uploaderName(file) {
  const state = getSessionState();
  if (file.uploaded_by && file.uploaded_by === state.user?.id) return currentUserName();
  return "Team";
}

function renderFiles(files) {
  if (!files.length) return emptyState("No files yet", "Upload project photos, documents, receipts, manuals, contracts, or before/after media.");
  return renderTable([
    { label: "File", render: (row) => `<strong>${escapeHtml(row.file_name)}</strong><br><small>${escapeHtml(row.category || "Project file")}</small>${row.notes ? `<p class="table-note">${escapeHtml(row.notes)}</p>` : ""}` },
    { label: "Project", render: (row) => `<strong>${escapeHtml(projectName(row))}</strong><br><small>${escapeHtml(customerName(row))}</small>` },
    { label: "Uploaded by", render: (row) => `<strong>${escapeHtml(uploaderName(row))}</strong><br><small>${dateLabel(row.created_at)}</small>` },
    { label: "Visibility", render: (row) => statusPill(row.visibility || "Team", row.visibility === "Customer" ? "success" : "info") },
    { label: "Action", render: (row) => `<button class="button button--secondary" type="button" data-open-file="${row.id}">Open</button>` },
  ], files);
}

function renderMessages(messages) {
  if (!messages.length) return emptyState("No messages yet", "Start customer or internal project communication from here.");
  return `<div class="chat-list message-feed">${messages.map((message) => `<article class="message" data-role="${escapeHtml(message.sender_role === "customer" ? "customer" : "team")}">
    <div class="message__head">
      <strong>${escapeHtml(actorName(message))}</strong>
      <small>${dateLabel(message.created_at)}</small>
    </div>
    <div class="context-line" aria-label="Message context">
      <span>Project: ${escapeHtml(projectName(message))}</span>
      <span>Customer: ${escapeHtml(customerName(message))}</span>
      <span>${escapeHtml(message.visibility || "Customer")} visibility</span>
    </div>
    <p>${escapeHtml(message.body)}</p>
    <div class="message__actions">
      ${button("Answer", { variant: "secondary", icon: "message", data: `data-answer-message="${escapeHtml(message.id)}"` })}
    </div>
  </article>`).join("")}</div>`;
}

function attachMessageActions(messages) {
  document.querySelectorAll("[data-answer-message]").forEach((element) => {
    element.addEventListener("click", () => {
      const message = messages.find((item) => item.id === element.dataset.answerMessage);
      if (message) openMessageModal(message);
    });
  });
}

function showProjectRequiredModal(actionLabel) {
  showModal("Create project first", `<div class="form-grid">
    <div class="inline-alert" data-tone="warning">${escapeHtml(actionLabel)} must belong to a project. Start from project intake, or add an agreed project first.</div>
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-modal-close>Close</button>
      <a class="button button--soft" href="#/app/leads?action=new" data-modal-close><span>Start project</span></a>
    </div>
  </div>`);
}

function bindProjectRequiredGate(formId, messageId, actionLabel) {
  const form = document.getElementById(formId);
  const message = document.getElementById(messageId);
  if (!form || !message) return null;
  const projectSelect = form.querySelector("[name='project_id']");
  const submitter = form.querySelector("button[type='submit']");
  const render = () => {
    const project = projects.find((item) => item.id === projectSelect?.value);
    message.innerHTML = project
      ? `<div class="inline-alert" data-tone="success"><strong>Project selected.</strong> This will stay inside the project workspace.</div>`
      : `<div class="inline-alert" data-tone="warning"><strong>Select a project before ${escapeHtml(actionLabel)}.</strong> Files and messages need a project context.</div>`;
    if (submitter) submitter.disabled = !project;
    return project;
  };
  projectSelect?.addEventListener("change", render);
  render();
  return { render };
}

async function loadTab(tab = "files") {
  const allProjects = await listProjects();
  projects = applyScopeToProjects(allProjects);
  if (tab === "messages") {
    const messages = applyScopeToRecords(await listMessages(), allProjects);
    document.getElementById("files-messages-list").innerHTML = renderMessages(messages);
    attachMessageActions(messages);
  } else {
    const files = applyScopeToRecords(await listFiles(), allProjects);
    document.getElementById("files-messages-list").innerHTML = renderFiles(files);
    document.querySelectorAll("[data-open-file]").forEach((element) => {
      element.addEventListener("click", async () => {
        const file = files.find((item) => item.id === element.dataset.openFile);
        if (!file) return;
        try {
          const url = await getSignedFileUrl(file);
          window.open(url, "_blank", "noopener");
        } catch (error) {
          toast(error.message, "error");
        }
      });
    });
  }
}

function openUploadModal() {
  if (!projects.length) {
    showProjectRequiredModal("File uploads");
    return;
  }
  const selectedProject = defaultProjectId(projects);
  showModal("Upload file", `<form id="file-form" class="form-grid">
    <div class="field"><label for="file-input">File</label><input id="file-input" name="file" type="file" required></div>
    <div class="field"><label for="file-project">Project</label><select id="file-project" name="project_id" required>${projectOptions(selectedProject)}</select></div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="file-category">Category</label><select id="file-category" name="category"><option>Project</option><option>Before</option><option>After</option><option>Contract</option><option>Receipt</option><option>Manual</option></select></div>
      <div class="field"><label for="file-visibility">Visibility</label><select id="file-visibility" name="visibility"><option>Team</option><option>Customer</option></select></div>
    </div>
    <div class="field"><label for="file-notes">Notes</label><textarea id="file-notes" name="notes"></textarea></div>
    <div id="file-form-message"></div>
    ${button("Upload", { type: "submit", icon: "upload" })}
  </form>`);
  const projectGate = bindProjectRequiredGate("file-form", "file-form-message", "uploading a file");
  document.getElementById("file-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const project = projectGate?.render();
    if (!project) return;
    const form = event.currentTarget;
    const submitter = form.querySelector("button[type='submit']");
    const file = form.querySelector("input[type='file']").files[0];
    setBusy(submitter, true, "Uploading...");
    try {
      const values = getFormData(form);
      values.customer_id = project.customer_id || defaultCustomerId(projects);
      await uploadWorkspaceFile(file, values);
      closeModal();
      toast("File uploaded.");
      await loadTab("files");
    } catch (error) {
      document.getElementById("file-form-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

function replyVisibility(message = {}) {
  return message.visibility === "Team" ? "Team" : "Customer";
}

function openMessageModal(replyTo = null) {
  if (!projects.length && !replyTo?.project_id) {
    showProjectRequiredModal("Messages");
    return;
  }
  const selectedProject = replyTo?.project_id || defaultProjectId(projects);
  const selectedVisibility = replyVisibility(replyTo || {});
  const replyContext = replyTo ? `<section class="reply-context">
    <strong>Answering ${escapeHtml(actorName(replyTo))}</strong>
    <small>${escapeHtml(projectName(replyTo))} - ${escapeHtml(customerName(replyTo))}</small>
    <p>${escapeHtml(replyTo.body || "")}</p>
  </section>` : "";
  showModal(replyTo ? "Answer message" : "New message", `<form id="message-form" class="form-grid">
    ${replyContext}
    <div class="field"><label for="message-project">Project</label><select id="message-project" name="project_id" required>${projectOptions(selectedProject)}</select></div>
    <input type="hidden" name="customer_id" value="${escapeHtml(replyTo?.customer_id || "")}">
    <div class="field"><label for="message-visibility">Visibility</label><select id="message-visibility" name="visibility"><option value="Customer" ${selectedVisibility === "Customer" ? "selected" : ""}>Customer update</option><option value="Team" ${selectedVisibility === "Team" ? "selected" : ""}>Internal team note</option></select></div>
    <input type="hidden" name="sender_role" value="team">
    <div class="field"><label for="message-body">Message</label><textarea id="message-body" name="body" required></textarea></div>
    <div id="message-form-message"></div>
    ${button(replyTo ? "Send Answer" : "Send Message", { type: "submit", icon: "message" })}
  </form>`);
  const projectGate = bindProjectRequiredGate("message-form", "message-form-message", replyTo ? "sending an answer" : "sending a message");
  document.getElementById("message-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const project = projectGate?.render();
    if (!project) return;
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      const values = getFormData(event.currentTarget);
      values.customer_id = project.customer_id || values.customer_id || defaultCustomerId(projects);
      const message = await createMessage(values);
      closeModal();
      if (values.visibility === "Team") {
        toast(replyTo ? "Internal answer posted." : "Internal note posted.");
      } else if (message.email_sent) {
        toast(replyTo ? "Answer posted and emailed." : "Message posted and emailed.");
      } else {
        toast(`Message posted, but email was not sent: ${message.email_error}`, "error");
      }
      await loadTab("messages");
    } catch (error) {
      document.getElementById("message-form-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

export async function mountFilesMessages(route) {
  const tab = route.module === "messages" ? "messages" : "files";
  document.getElementById("file-upload")?.addEventListener("click", openUploadModal);
  document.getElementById("message-new")?.addEventListener("click", () => openMessageModal());
  await loadTab(tab).catch((error) => {
    document.getElementById("files-messages-list").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  });
  if (route?.query?.action === "upload") openUploadModal();
  if (route?.query?.action === "new" && tab === "messages") openMessageModal();
}
