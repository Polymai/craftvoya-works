import { createCustomer, getCustomerProfile, listCustomers, updateCustomer } from "../api/customers.js";
import { listProjects, updateProject } from "../api/projects.js";
import { applyScopeToCustomers } from "../state/workScope.js";
import { button, closeModal, emptyState, escapeHtml, formatMoney, getFormData, loadingState, renderTable, setBusy, showModal, statusPill, toast } from "../ui/components.js";

let customerCache = [];
let selectedCustomerProfile = null;

export function renderCustomers() {
  return `<section class="module">
    <header class="module-header">
      <div>
        <h1>Customer registry</h1>
      </div>
    </header>
    <div class="module-actions module-actions--primary" id="customer-actions"></div>
    <div id="customer-module-body">${loadingState("Loading customers...")}</div>
  </section>`;
}

function renderCustomerList(customers) {
  if (!customers.length) return emptyState("No customers yet", "Create a customer or start project intake.");
  return renderTable([
    { label: "Customer", render: (row) => `<strong>${escapeHtml(row.name)}</strong><br><small>${escapeHtml(row.email || row.phone || "")}</small>` },
    { label: "Status", render: (row) => statusPill(row.status || "Active", "success") },
    { label: "Address", render: (row) => escapeHtml(row.address || "Not set") },
    { label: "Action", render: (row) => `<button class="button button--secondary" type="button" data-open-customer="${row.id}">Open</button>` },
  ], customers);
}

async function loadCustomers() {
  const [allCustomers, allProjects] = await Promise.all([listCustomers(), listProjects()]);
  customerCache = applyScopeToCustomers(allCustomers, allProjects);
  renderCustomerBody();
}

function profileSummary(profile) {
  return `<div class="grid">
    <article class="record-card">
      <div class="record-meta">${statusPill(profile.customer.status || "Active", "success")}<span>${escapeHtml(profile.customer.email || profile.customer.phone || "")}</span></div>
      <h3>${escapeHtml(profile.customer.name)}</h3>
      <p>${escapeHtml(profile.customer.address || "No address set.")}</p>
      ${profile.customer.notes ? `<p>${escapeHtml(profile.customer.notes)}</p>` : ""}
      <div class="module-actions">
        <button class="button button--secondary" type="button" data-edit-customer="${profile.customer.id}">Edit customer</button>
        <button class="button button--soft" type="button" data-link-project="${profile.customer.id}">Link project</button>
      </div>
    </article>
    <div class="grid grid--3">
      <article class="record-card"><h3>Projects</h3><p>${profile.projects.length} linked project(s)</p></article>
      <article class="record-card"><h3>Payments</h3><p>${formatMoney(profile.payments.reduce((sum, payment) => sum + Number(payment.amount_cents || 0), 0))} total requested</p></article>
      <article class="record-card"><h3>Files</h3><p>${profile.files.length} uploaded item(s)</p></article>
    </div>
  </div>`;
}

function linkedWork(profile) {
  if (!profile) return emptyState("Select a customer", "Open a customer before reviewing linked projects, payments, and files.");
  return `<div class="grid">
    <article class="card"><div class="card__body">
      <h2>${escapeHtml(profile.customer.name)} linked work</h2>
      ${profile.projects.length ? renderTable([
        { label: "Project", render: (row) => `<strong><a href="#/app/projects?project=${row.id}">${escapeHtml(row.name)}</a></strong><br><small>${escapeHtml(row.address || row.status || "")}</small>` },
        { label: "Budget", render: (row) => formatMoney(row.budget_cents || 0) },
        { label: "Progress", render: (row) => `${Number(row.progress || 0)}%` },
      ], profile.projects) : emptyState("No linked projects", "Link an existing project or create the next project from Projects.")}
    </div></article>
    <div class="grid grid--2">
      <article class="card"><div class="card__body">
        <h2>Payments</h2>
        ${profile.payments.length ? renderTable([
          { label: "Request", render: (row) => `<strong>${escapeHtml(row.title)}</strong><br><small>${escapeHtml(row.status || "")}</small>` },
          { label: "Amount", render: (row) => formatMoney(row.amount_cents || 0, row.currency) },
        ], profile.payments) : emptyState("No payment requests", "Payment requests for this customer will show here.")}
      </div></article>
      <article class="card"><div class="card__body">
        <h2>Files</h2>
        ${profile.files.length ? renderTable([
          { label: "File", render: (row) => `<strong>${escapeHtml(row.file_name)}</strong><br><small>${escapeHtml(row.category || "Project file")}</small>` },
          { label: "Visibility", render: (row) => statusPill(row.visibility || "Team", row.visibility === "Customer" ? "success" : "info") },
        ], profile.files) : emptyState("No files", "Uploaded files linked to this customer will show here.")}
      </div></article>
    </div>
  </div>`;
}

function renderCustomerDetail(profile) {
  return `<div class="grid">
    <article class="card"><div class="card__body"><h2>Profile</h2>${profileSummary(profile)}</div></article>
    ${linkedWork(profile)}
  </div>`;
}

function renderCustomerBody() {
  const root = document.getElementById("customer-module-body");
  if (!root) return;
  renderCustomerActions();
  if (selectedCustomerProfile) {
    root.innerHTML = renderCustomerDetail(selectedCustomerProfile);
    bindProfileActions();
    return;
  }
  root.innerHTML = renderCustomerList(customerCache);
  bindCustomerRows();
}

function renderCustomerActions() {
  const root = document.getElementById("customer-actions");
  if (!root) return;
  root.classList.toggle("customer-actions--detail", Boolean(selectedCustomerProfile));
  root.innerHTML = `${selectedCustomerProfile ? '<button class="button button--secondary" type="button" id="customer-back">Back to Customers</button>' : ""}${button("New Customer", { id: "customer-new", icon: "plus" })}`;
  document.getElementById("customer-back")?.addEventListener("click", () => {
    selectedCustomerProfile = null;
    renderCustomerBody();
  });
  document.getElementById("customer-new")?.addEventListener("click", () => openCustomerModal());
}

function bindProfileActions() {
  document.querySelector("[data-edit-customer]")?.addEventListener("click", () => openCustomerModal(selectedCustomerProfile?.customer));
  document.querySelector("[data-link-project]")?.addEventListener("click", () => openLinkProjectModal(selectedCustomerProfile?.customer));
}

function bindCustomerRows() {
  document.querySelectorAll("[data-open-customer]").forEach((element) => {
    element.addEventListener("click", async () => {
      const root = document.getElementById("customer-module-body");
      root.innerHTML = loadingState("Loading customer profile...");
      try {
        selectedCustomerProfile = await getCustomerProfile(element.dataset.openCustomer);
        renderCustomerBody();
      } catch (error) {
        root.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
      }
    });
  });
}

function formatTagsValue(customer) {
  const tags = customer?.tags;
  if (Array.isArray(tags)) return tags.join(", ");
  if (typeof tags === "string") return tags;
  return "";
}

function openCustomerModal(customer = null) {
  showModal(customer ? "Edit customer" : "New customer", `<form id="customer-form" class="form-grid">
    <div class="field"><label for="customer-name">Name</label><input id="customer-name" name="name" value="${escapeHtml(customer?.name || "")}" required></div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="customer-email">Email</label><input id="customer-email" type="email" name="email" value="${escapeHtml(customer?.email || "")}"></div>
      <div class="field"><label for="customer-phone">Phone</label><input id="customer-phone" name="phone" value="${escapeHtml(customer?.phone || "")}"></div>
    </div>
    <div class="field"><label for="customer-address">Address</label><input id="customer-address" name="address" value="${escapeHtml(customer?.address || "")}"></div>
    <div class="field"><label for="customer-tags">Tags</label><input id="customer-tags" name="tags" value="${escapeHtml(formatTagsValue(customer))}"></div>
    <div class="field"><label for="customer-notes">Notes</label><textarea id="customer-notes" name="notes">${escapeHtml(customer?.notes || "")}</textarea></div>
    <div id="customer-form-message"></div>
    ${button(customer ? "Save Customer" : "Create Customer", { type: "submit", icon: customer ? "settings" : "plus" })}
  </form>`);
  document.getElementById("customer-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      if (customer) await updateCustomer(customer.id, getFormData(event.currentTarget));
      else await createCustomer(getFormData(event.currentTarget));
      closeModal();
      toast(customer ? "Customer updated." : "Customer created.");
      if (customer?.id) selectedCustomerProfile = await getCustomerProfile(customer.id).catch(() => selectedCustomerProfile);
      await loadCustomers();
    } catch (error) {
      document.getElementById("customer-form-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

async function openLinkProjectModal(customer) {
  showModal("Link project", `<div id="link-project-body">${loadingState("Loading projects...")}</div>`);
  const body = document.getElementById("link-project-body");
  try {
    const projects = (await listProjects()).filter((project) => !project.customer_id || project.customer_id === customer.id);
    if (!projects.length) {
      body.innerHTML = emptyState("No projects yet", "Create a project first, then link it to this customer.");
      return;
    }
    body.innerHTML = `<form id="link-project-form" class="form-grid">
      <div class="field">
        <label for="link-project-id">Project</label>
        <select id="link-project-id" name="project_id" required>
          <option value="">Select a project</option>
          ${projects.map((project) => `<option value="${project.id}">${escapeHtml(project.name)}${project.customers?.name ? ` - currently ${escapeHtml(project.customers.name)}` : ""}</option>`).join("")}
        </select>
      </div>
      <div id="link-project-message"></div>
      ${button("Link Project", { type: "submit", icon: "projects" })}
    </form>`;
    document.getElementById("link-project-form")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const submitter = event.currentTarget.querySelector("button[type='submit']");
      const values = getFormData(event.currentTarget);
      setBusy(submitter, true);
      try {
        await updateProject(values.project_id, { customer_id: customer.id });
        closeModal();
        toast("Project linked.");
        const profile = await getCustomerProfile(customer.id);
        selectedCustomerProfile = profile;
        renderCustomerBody();
      } catch (error) {
        document.getElementById("link-project-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
      } finally {
        setBusy(submitter, false);
      }
    });
  } catch (error) {
    body.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  }
}

export async function mountCustomers(route) {
  renderCustomerActions();
  await loadCustomers().catch((error) => {
    document.getElementById("customer-module-body").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  });
  if (route?.query?.action === "new") openCustomerModal();
}
