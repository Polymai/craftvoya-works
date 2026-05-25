import { createPayment, listPayments, PAYMENT_STATUSES, updatePaymentStatus } from "../api/payments.js";
import { listProjects } from "../api/projects.js";
import { applyScopeToProjects, applyScopeToRecords, defaultProjectId } from "../state/workScope.js";
import { button, closeModal, dateLabel, emptyState, escapeHtml, formatMoney, getFormData, loadingState, renderTable, setBusy, showModal, statusPill, toast } from "../ui/components.js";

let projects = [];
let paymentCache = [];
let activePaymentTab = "open";
const PAYMENT_TABS = [
  ["open", "Open"],
  ["draft", "Draft"],
  ["paid", "Paid"],
  ["archived", "Archived"],
];

export function renderPaymentsInvoices() {
  return `<section class="module">
    <header class="module-header">
      <div>
        <h1>Payment requests</h1>
      </div>
    </header>
    <div class="module-actions module-actions--primary">
      ${button("New Payment Request", { id: "payment-new", icon: "plus" })}
    </div>
    <div class="segmented module-tabs">
      ${PAYMENT_TABS.map(([key, label]) => `<button type="button" data-payment-tab="${key}" class="${key === activePaymentTab ? "is-active" : ""}">${label}</button>`).join("")}
    </div>
    <div class="inline-alert" data-tone="info">Project payments are manual until a contractor-owned payment account is connected. Send requests to the portal, then mark money received when it reaches the company account.</div>
    <div id="payment-list">${loadingState("Loading payments...")}</div>
  </section>`;
}

function paymentTone(status) {
  if (status === "Paid") return "success";
  if (status === "Overdue" || status === "Canceled") return "danger";
  if (status === "Draft") return "info";
  return "warning";
}

function paymentActions(row) {
  const actions = [];
  if (row.status === "Draft" || row.status === "Canceled") {
    actions.push(button("Send to portal", { variant: "soft", data: `data-payment-action="${escapeHtml(row.id)}" data-payment-status="Sent"` }));
  }
  if (row.status !== "Paid" && row.status !== "Canceled") {
    actions.push(button("Mark paid", { variant: "secondary", data: `data-payment-action="${escapeHtml(row.id)}" data-payment-status="Paid"` }));
  }
  if (row.status === "Sent" || row.status === "Overdue") {
    actions.push(button("Partly paid", { variant: "secondary", data: `data-payment-action="${escapeHtml(row.id)}" data-payment-status="Partly paid"` }));
  }
  if (row.status === "Sent" || row.status === "Partly paid") {
    actions.push(button("Mark overdue", { variant: "secondary", data: `data-payment-action="${escapeHtml(row.id)}" data-payment-status="Overdue"` }));
  }
  if (row.status !== "Canceled" && row.status !== "Paid") {
    actions.push(button("Cancel", { variant: "secondary", data: `data-payment-action="${escapeHtml(row.id)}" data-payment-status="Canceled"` }));
  }
  return actions.join("");
}

function renderPayments(payments) {
  if (!payments.length) return emptyState("No payment requests yet", "Create a deposit or invoice-light request for a project.");
  return renderTable([
    { label: "Request", render: (row) => `<strong>${escapeHtml(row.title)}</strong><br><small>${escapeHtml(row.invoice_number || "")}</small>${row.notes ? `<p class="table-note">${escapeHtml(row.notes)}</p>` : ""}` },
    { label: "Project", render: (row) => escapeHtml(row.projects?.name || "No project") },
    { label: "Customer", render: (row) => escapeHtml(row.customers?.name || "No customer") },
    { label: "Amount", render: (row) => formatMoney(row.amount_cents, row.currency) },
    { label: "Due", render: (row) => dateLabel(row.due_date) },
    { label: "Status", render: (row) => statusPill(row.status, paymentTone(row.status)) },
    { label: "Action", render: paymentActions },
  ], payments);
}

function paymentsForTab() {
  if (activePaymentTab === "draft") return paymentCache.filter((payment) => payment.status === "Draft");
  if (activePaymentTab === "paid") return paymentCache.filter((payment) => payment.status === "Paid" || payment.status === "Partly paid");
  if (activePaymentTab === "archived") return paymentCache.filter((payment) => payment.status === "Canceled");
  return paymentCache.filter((payment) => payment.status !== "Paid" && payment.status !== "Canceled");
}

function bindPaymentActions() {
  document.querySelectorAll("[data-payment-action]").forEach((element) => {
    element.addEventListener("click", async () => {
      const nextStatus = element.dataset.paymentStatus;
      setBusy(element, true, "Saving...");
      try {
        await updatePaymentStatus(element.dataset.paymentAction, nextStatus);
        toast(nextStatus === "Sent" ? "Payment request is visible in the customer portal." : "Payment status updated.");
        await loadPayments();
      } catch (error) {
        toast(error.message, "error");
      } finally {
        setBusy(element, false);
      }
    });
  });
}

function renderPaymentList() {
  document.getElementById("payment-list").innerHTML = renderPayments(paymentsForTab());
  bindPaymentActions();
}

async function loadPayments() {
  const allProjects = await listProjects();
  paymentCache = applyScopeToRecords(await listPayments(), allProjects);
  renderPaymentList();
}

function setPaymentTab(tab) {
  activePaymentTab = PAYMENT_TABS.some(([key]) => key === tab) ? tab : "open";
  document.querySelectorAll("[data-payment-tab]").forEach((buttonElement) => {
    buttonElement.classList.toggle("is-active", buttonElement.dataset.paymentTab === activePaymentTab);
  });
  renderPaymentList();
}

function projectOptions(selected = "") {
  return `<option value="" ${selected ? "" : "selected"} disabled>Select project</option>${projects.map((project) => `<option value="${project.id}" ${selected === project.id ? "selected" : ""}>${escapeHtml(project.name || project.title)}</option>`).join("")}`;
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
      ? `<div class="inline-alert" data-tone="success"><strong>Project selected.</strong> The request will use the project's customer and portal.</div>`
      : `<div class="inline-alert" data-tone="warning"><strong>Select a project before ${escapeHtml(actionLabel)}.</strong> Payment requests must belong to a project.</div>`;
    if (submitter) submitter.disabled = !project;
    return project;
  };
  projectSelect?.addEventListener("change", render);
  render();
  return { render };
}

function openPaymentModal() {
  if (!projects.length) {
    showModal("Create project first", `<div class="form-grid">
      <div class="inline-alert" data-tone="warning">Payment requests must belong to a project. Start from project intake, or add an agreed project before requesting payment.</div>
      <div class="module-actions">
        <button class="button button--secondary" type="button" data-modal-close>Close</button>
        <a class="button button--soft" href="#/app/leads?action=new" data-modal-close><span>Start project</span></a>
      </div>
    </div>`);
    return;
  }
  const selectedProject = defaultProjectId(projects);
  showModal("New payment request", `<form id="payment-form" class="form-grid">
    <div class="field"><label for="payment-title">Title</label><input id="payment-title" name="title" required></div>
    <div class="field"><label for="payment-project">Project</label><select id="payment-project" name="project_id" required>${projectOptions(selectedProject)}</select></div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="payment-amount">Amount</label><input id="payment-amount" name="amount" type="text" inputmode="numeric" pattern="[0-9 .,-]*" autocomplete="off" required></div>
      <div class="field"><label for="payment-due">Due date</label><input id="payment-due" name="due_date" type="date"></div>
    </div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="payment-invoice">Invoice number</label><input id="payment-invoice" name="invoice_number"></div>
      <div class="field"><label for="payment-status">Status</label><select id="payment-status" name="status">${PAYMENT_STATUSES.map((status) => `<option>${status}</option>`).join("")}</select></div>
    </div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="payment-method">Payment method</label><select id="payment-method" name="payment_method"><option>Bank transfer</option><option>Swish</option><option>Invoice</option><option>Other</option></select></div>
      <div class="field"><label for="payment-note">Customer note</label><input id="payment-note" name="notes" placeholder="Deposit, final invoice, material advance..."></div>
    </div>
    <div id="payment-form-message"></div>
    ${button("Create Request", { type: "submit", icon: "plus" })}
  </form>`);
  const projectGate = bindProjectRequiredGate("payment-form", "payment-form-message", "creating a payment request");
  document.getElementById("payment-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const project = projectGate?.render();
    if (!project) return;
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      const values = getFormData(event.currentTarget);
      values.customer_id = project.customer_id || "";
      await createPayment(values);
      closeModal();
      toast("Payment request created.");
      await loadPayments();
    } catch (error) {
      document.getElementById("payment-form-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

export async function mountPaymentsInvoices(route) {
  const allProjects = await listProjects().catch(() => []);
  projects = applyScopeToProjects(allProjects);
  document.getElementById("payment-new")?.addEventListener("click", openPaymentModal);
  document.querySelectorAll("[data-payment-tab]").forEach((buttonElement) => {
    buttonElement.addEventListener("click", () => setPaymentTab(buttonElement.dataset.paymentTab));
  });
  await loadPayments().catch((error) => {
    document.getElementById("payment-list").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  });
}
