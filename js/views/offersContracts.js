import { listLeads } from "../api/leads.js";
import { createProjectFromContract, listProjects } from "../api/projects.js";
import { acceptContract, CONTRACT_STATUSES, createAgreementFromSource, createContractFromOffer, generateAgreementDraft, listContracts, listOffers, OFFER_STATUSES, sendContract, updateContract, updateOffer } from "../api/offersContracts.js";
import { getWorkspaceSettings } from "../api/workspaces.js";
import { sendContractEmail, sendOfferEmail } from "../api/email.js";
import { navigate } from "../lib/router.js";
import { getSessionState } from "../state/session.js";
import { applyScopeToProjects, applyScopeToRecords } from "../state/workScope.js";
import { button, closeModal, emptyState, escapeHtml, formatMoney, getFormData, loadingState, processLoader, renderTable, setBusy, showModal, statusPill, toast, workflowRail } from "../ui/components.js";

let projects = [];
let leads = [];
let offers = [];
let contracts = [];
let workspaceSettings = null;
const AGREEMENT_WORKFLOW_STEPS = ["Intake", "Agreement", "Signature", "Work"];

export function renderOffersContracts(route) {
  return `<section class="module">
    <header class="module-header">
      <div>
        <h1>Agreements</h1>
      </div>
    </header>
    <div class="module-actions module-actions--primary">
      ${button("New Agreement", { id: "offer-new", icon: "plus" })}
    </div>
    ${workflowRail(AGREEMENT_WORKFLOW_STEPS, 0, "Create complete project intake, review one agreement, send it for signature, then start work.", { tone: "info", label: "Agreement workflow", className: "workflow-rail--module" })}
    <div id="documents-list">${loadingState("Loading documents...")}</div>
  </section>`;
}

function projectOptionsFor(selected = "") {
  const customerProjects = projects.filter((project) => project.customer_id);
  return `<option value="" ${selected ? "" : "selected"}>No project yet</option>${customerProjects.map((project) => {
    const customerName = project.customers?.name ? `${project.customers.name} - ` : "";
    return `<option value="${project.id}" ${selected === project.id ? "selected" : ""}>${escapeHtml(`${customerName}${project.name}`)}</option>`;
  }).join("")}`;
}

function leadOptionsFor(selected = "") {
  const openLeads = leads.filter((lead) => lead.status !== "Lost" || lead.id === selected);
  return `<option value="" ${selected ? "" : "selected"} disabled>Select project intake</option>${openLeads.map((lead) => {
    const customerName = lead.customers?.name ? `${lead.customers.name} - ` : "";
    return `<option value="${lead.id}" ${selected === lead.id ? "selected" : ""}>${escapeHtml(`${customerName}${lead.name}`)}</option>`;
  }).join("")}`;
}

function optionalNumber(value) {
  const compact = String(value ?? "").trim().replace(/\s/g, "").replace(/[^\d.,-]/g, "");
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
  const number = Number(normalized || 0);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function defaultLaborRate() {
  const cents = Number(workspaceSettings?.default_labor_rate_cents);
  return Number.isFinite(cents) ? Math.round(cents / 100) : 650;
}

function offerEstimateFromModal() {
  const materials = document.getElementById("offer-estimate-materials")?.value?.trim() || "";
  const assumptions = document.getElementById("offer-estimate-assumptions")?.value?.trim() || "";
  return {
    materials,
    labor_hours: optionalNumber(document.getElementById("offer-estimate-labor-hours")?.value),
    labor_rate: optionalNumber(document.getElementById("offer-estimate-labor-rate")?.value),
    assumptions,
  };
}

function agreementEstimateFromModal() {
  const estimate = offerEstimateFromModal();
  estimate.amount = optionalNumber(document.getElementById("offer-amount")?.value);
  estimate.vat_rate = optionalNumber(document.getElementById("agreement-vat-rate")?.value);
  return estimate;
}

function calculatedEstimateTotal(estimate = {}) {
  const labor = Number(estimate.labor_hours || 0) * Number(estimate.labor_rate || 0);
  return Number.isFinite(labor) && labor > 0 ? Math.round(labor) : "";
}

function draftAmountValue(draft = {}, estimate = {}) {
  const candidates = [
    draft.amount,
    draft.total_excl_vat,
    draft.total_excluding_vat,
    draft.total_price_estimate,
    draft.price_excl_vat,
    draft.estimated_total,
  ];
  const value = candidates.map(optionalNumber).find((item) => item);
  return value || calculatedEstimateTotal(estimate) || "";
}

function listText(value) {
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (typeof item === "object" && item !== null) {
        return [item.name, item.quantity, item.unit, item.unit_price, item.subtotal]
          .filter((part) => part !== undefined && part !== null && part !== "")
          .join(" ");
      }
      return String(item || "");
    }).filter(Boolean).join("\n");
  }
  return String(value || "");
}

function stripOfferEstimateFields(values) {
  const cleaned = { ...values };
  delete cleaned.estimate_materials;
  delete cleaned.estimate_labor_hours;
  delete cleaned.estimate_labor_rate;
  delete cleaned.estimate_assumptions;
  delete cleaned.vat_rate;
  return cleaned;
}

function offerStatusOptions(selected = "Draft") {
  return OFFER_STATUSES
    .filter((status) => status !== "Approved")
    .map((status) => `<option ${selected === status ? "selected" : ""}>${status}</option>`)
    .join("");
}

function offerStatusField(offer) {
  if (offer?.status === "Approved") {
    return `<div class="field"><label>Status</label><div class="signature-box">${statusPill("Approved by customer", "success")}</div></div>`;
  }
  return `<div class="field"><label for="offer-status">Status</label><select id="offer-status" name="status">${offerStatusOptions(offer?.status || "Draft")}</select></div>`;
}

function portalCodeForOffer(offer) {
  return offer.projects?.portal_access_code || projects.find((project) => project.id === offer.project_id)?.portal_access_code || "";
}

function portalUrl(code) {
  if (!code) return "";
  return `${window.location.origin}${window.location.pathname}#/portal/${encodeURIComponent(code)}`;
}

function contractPortalCode(contract) {
  return contract.projects?.portal_access_code || projects.find((project) => project.id === contract.project_id)?.portal_access_code || "";
}

function linkedContractForOffer(offerId) {
  return contracts.find((contract) => contract.offer_id === offerId);
}

function isAddedWorkText(value = "") {
  return /\b(added work|additional work|change order|amendment|extra work|tillaggsarbete|tilläggsarbete|tillagg|tillägg|extra)\b/i.test(String(value || ""));
}

function isAddedWorkOffer(offer = {}) {
  const text = `${offer.title || ""} ${offer.body || ""}`;
  return Boolean(offer.project_id && (isAddedWorkText(text) || (offer.ai_generated && !offer.lead_id)));
}

function isAddedWorkContract(contract = {}) {
  const offer = contract.offers || {};
  const text = `${contract.title || ""} ${contract.body || ""} ${offer.title || ""} ${offer.body || ""}`;
  return Boolean(contract.project_id && isAddedWorkText(text));
}

function customerForDocument(record = {}) {
  return record.projects?.customers || record.customers || {};
}

function humanList(items = []) {
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function documentCustomerEmail(record = {}) {
  return customerForDocument(record).email || "";
}

function sendableAgreementIssues(record = {}) {
  const issues = [];
  if (!record.project_id) issues.push("project portal shell");
  if (!documentCustomerEmail(record)) issues.push("customer email");
  if (!String(record.title || "").trim()) issues.push("agreement title");
  if (!String(record.body || "").trim()) issues.push("agreement text");
  if (Number(record.offers?.amount_cents || record.amount_cents || 0) <= 0) issues.push("total price estimate excl. VAT");
  return issues;
}

function assertSendableAgreement(record = {}, label = "agreement") {
  const issues = sendableAgreementIssues(record);
  if (issues.length) throw new Error(`Add ${humanList(issues)} before sending the ${label}.`);
}

function sourceNameForDocument(record = {}) {
  return record.projects?.name || record.leads?.name || "Sales document";
}

function sourceDetailForDocument(record = {}) {
  const customer = customerForDocument(record);
  const source = sourceNameForDocument(record);
  const label = record.project_id ? "Project" : record.lead_id ? "Intake" : "Source";
  if (customer.name && source && customer.name !== source) return `${label}: ${source} - ${customer.name}`;
  return `${label}: ${source || customer.name || "Customer"}`;
}

function renderDocumentProjectDetails(record = {}, customer = {}) {
  const project = record.projects || {};
  const lead = record.leads || {};
  const rows = [
    ["Customer", customer.name],
    ["Customer email", customer.email],
    ["Customer phone", customer.phone],
    ["Intake", lead.name],
    ["Intake notes", lead.description],
    ["Project", project.name],
    ["Site address", project.address],
    ["Scope", project.description || lead.description],
  ].filter(([, value]) => value);
  if (!rows.length) return "";
  return `<div class="business-details">
    <h3>Customer and scope</h3>
    <dl>${rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>
  </div>`;
}

function offerTone(status) {
  if (status === "Approved") return "success";
  if (status === "Rejected") return "danger";
  if (status === "Sent") return "info";
  return "warning";
}

function offerFlowState(offer) {
  const contract = linkedContractForOffer(offer.id);
  if (isAddedWorkOffer(offer)) {
    const steps = ["Added work", "Approval", "Agreement", "Work"];
    if (contract?.status === "Accepted") return { current: 3, note: "Added work is signed and attached to the active project.", tone: "success", steps };
    if (contract?.status === "Sent") return { current: 2, note: "Agreement sent. Waiting for the customer to sign.", tone: "info", steps };
    if (contract?.status === "Draft") return { current: 2, note: "Customer approved the added cost. Review the agreement before sending it for signature.", tone: "success", steps };
    if (offer.status === "Approved") return { current: 2, note: "Customer approved the added cost. Create or review the agreement next.", tone: "success", steps };
    if (offer.status === "Sent") return { current: 1, note: "Added-cost approval request sent to the customer portal.", tone: "info", steps };
    if (offer.status === "Rejected") return { current: 1, note: "Customer rejected this added work.", tone: "danger", steps };
    return { current: 0, note: "Draft added-work request. Send it only when the added scope and cost are clear.", tone: "warning", steps };
  }
  const steps = AGREEMENT_WORKFLOW_STEPS;
  if (contract?.status === "Accepted" && contract?.project_id) return { current: 3, note: "Agreement signed and work can proceed in the project workspace.", tone: "success", steps };
  if (contract?.status === "Accepted") return { current: 3, note: "Agreement signed. Start the project workspace next.", tone: "success", steps };
  if (contract?.status === "Sent") return { current: 2, note: "Agreement sent. Waiting for the customer to sign.", tone: "info", steps };
  if (contract?.status === "Draft") return { current: 1, note: "Agreement draft ready. Review scope, price, and terms before sending.", tone: "info", steps };
  if (offer.status === "Approved") return { current: 1, note: "Agreement pricing approved. Review the agreement before sending.", tone: "success", steps };
  if (offer.status === "Sent") return { current: 1, note: "Agreement pricing sent. Waiting for customer approval.", tone: "info", steps };
  if (offer.status === "Rejected") return { current: 1, note: "Agreement pricing rejected.", tone: "danger", steps };
  return { current: 1, note: "Agreement draft. Review scope, price, and terms before sending.", tone: "warning", steps };
}

function renderOfferFlow(offer) {
  const flow = offerFlowState(offer);
  return workflowRail(flow.steps || AGREEMENT_WORKFLOW_STEPS, flow.current, flow.note, { tone: flow.tone, label: "Agreement workflow", className: "workflow-rail--compact" });
}

function contractWorkflowState(contract = {}) {
  if (isAddedWorkContract(contract)) {
    const steps = ["Added work", "Approval", "Agreement", "Work"];
    if (contract.status === "Accepted") return { current: 3, note: "Added work is signed and attached to the active project.", tone: "success", steps };
    if (contract.status === "Sent") return { current: 2, note: "Amendment sent. Waiting for the customer to sign.", tone: "info", steps };
    if (contract.status === "Draft") return { current: 2, note: "Added cost is approved. Review the amendment before sending.", tone: "info", steps };
    return { current: 2, note: "Review the amendment before sending it for signature.", tone: "warning", steps };
  }
  const steps = AGREEMENT_WORKFLOW_STEPS;
  if (contract.status === "Accepted") return { current: 3, note: "Agreement signed. Work can proceed in the project workspace.", tone: "success", steps };
  if (contract.status === "Sent") return { current: 2, note: "Agreement sent. Waiting for the customer to sign or request changes.", tone: "info", steps };
  if (contract.status === "Draft") return { current: 1, note: "Agreement draft ready. Review scope, price, and terms before sending.", tone: "info", steps };
  return { current: 1, note: "Review the agreement before sending it for customer signature.", tone: "warning", steps };
}

function renderContractFlow(contract) {
  const flow = contractWorkflowState(contract);
  return workflowRail(flow.steps || AGREEMENT_WORKFLOW_STEPS, flow.current, flow.note, { tone: flow.tone, label: "Agreement workflow", className: "workflow-rail--compact" });
}

function renderOfferActions(row) {
  const isAddedWork = isAddedWorkOffer(row);
  const actions = [
    `<button class="button button--secondary" type="button" data-edit-offer="${row.id}">Edit</button>`,
    `<button class="button button--secondary" type="button" data-preview-offer="${row.id}">Preview</button>`,
  ];
  if (row.status === "Draft" || row.status === "Rejected") {
    actions.push(`<button class="button button--soft" type="button" data-send-offer="${row.id}">${row.project_id ? isAddedWork ? "Send added-cost approval" : "Send to portal" : "Mark sent"}</button>`);
  } else if (row.status === "Sent") {
    if (row.project_id) actions.push(`<button class="button button--soft" type="button" data-copy-offer-link="${row.id}">Copy portal link</button>`);
    actions.push(`<button class="button button--soft" type="button" data-approve-offer="${row.id}">Mark customer approved</button>`);
  } else if (row.status === "Approved") {
    const linkedContract = linkedContractForOffer(row.id);
    actions.push(`<span class="status-pill" data-tone="success">Customer approved</span>`);
    actions.push(linkedContract
      ? `<button class="button button--soft" type="button" data-edit-contract="${linkedContract.id}">${isAddedWork ? "Review amendment" : "Review agreement"}</button>`
      : `<button class="button button--soft" type="button" data-create-contract-from-offer="${row.id}">${isAddedWork ? "Create amendment" : "Create agreement"}</button>`);
  }
  return actions.join(" ");
}

async function sendEmailWithToast(sendPromise, successMessage, fallbackMessage) {
  try {
    const result = await sendPromise;
    if (result?.sent) toast(successMessage);
    else throw new Error(fallbackMessage);
  } catch (error) {
    throw new Error(`${fallbackMessage}: ${error.message}`);
  }
}

function renderOfferCard(row) {
  const isAddedWork = isAddedWorkOffer(row);
  return `<article class="record-card document-card offer-card">
    ${renderOfferFlow(row)}
    <div class="document-card__body">
      <div class="document-card__main">
        <span class="document-card__eyebrow">${isAddedWork ? "Added work approval" : "Agreement pricing"}</span>
        <h3>${escapeHtml(row.title)}</h3>
        <p>${escapeHtml(sourceDetailForDocument(row))}</p>
      </div>
      <dl class="document-card__facts">
        <div><dt>${isAddedWork ? "Added cost" : "Amount"}</dt><dd>${escapeHtml(formatMoney(row.amount_cents, row.currency))}</dd></div>
        <div><dt>Status</dt><dd>${statusPill(row.status, offerTone(row.status))}</dd></div>
      </dl>
    </div>
    <div class="module-actions document-card__actions">${renderOfferActions(row)}</div>
  </article>`;
}

function renderOffers() {
  if (!offers.length) return emptyState("No agreement pricing yet", "Create an agreement from reviewed project intake.");
  return `<div class="document-card-list">${offers.map(renderOfferCard).join("")}</div>`;
}

function businessDetailRows(settings = {}) {
  return [
    ["Org number", settings.organization_number],
    ["VAT", settings.vat_number],
    ["Address", settings.company_address],
    ["Billing email", settings.billing_email],
    ["Phone", settings.phone],
    ["Website", settings.website],
    ["F-tax", settings.f_tax_registered ? "Registered" : ""],
    ["VAT rate", settings.default_vat_rate === 0 || settings.default_vat_rate ? `${settings.default_vat_rate}%` : ""],
  ].filter(([, value]) => value);
}

function renderDocumentBusinessDetails(settings = {}) {
  const rows = businessDetailRows(settings);
  if (!rows.length) return "";
  return `<div class="business-details">
    <h3>${escapeHtml(settings.company_name || getSessionState().workspace?.name || "Company details")}</h3>
    <dl>${rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>
  </div>`;
}

function contractSourceLabel(row) {
  const sourceName = row.projects?.name || row.leads?.name || "No project yet";
  if (isAddedWorkContract(row)) return `Added work for ${sourceName}`;
  return row.offers?.title ? `${sourceName} - agreement draft` : sourceName;
}

function contractStatusTone(status) {
  if (status === "Accepted") return "success";
  if (status === "Archived") return "warning";
  return "info";
}

function agreementStatusLabel(status) {
  return status === "Accepted" ? "Signed" : status;
}

function renderContractActions(row) {
  const isAddedWork = isAddedWorkContract(row);
  const actions = [
    `<button class="button button--secondary" type="button" data-edit-contract="${row.id}">${isAddedWork ? "Review amendment" : "Review agreement"}</button>`,
    `<button class="button button--secondary" type="button" data-print-contract="${row.id}">Print</button>`,
  ];
  if (row.status === "Draft") {
    actions.push(`<button class="button button--soft" type="button" data-send-contract="${row.id}">${row.project_id ? "Send for signature" : "Mark sent"}</button>`);
  } else if (row.status === "Sent") {
    if (row.project_id) actions.push(`<button class="button button--soft" type="button" data-copy-contract-link="${row.id}">Copy portal link</button>`);
    actions.push(`<button class="button button--soft" type="button" data-accept-contract="${row.id}">Mark signed</button>`);
  } else if (row.status === "Accepted") {
    actions.push(`<span class="status-pill" data-tone="success">Signed</span>`);
    actions.push(row.project_id
      ? `<a class="button button--soft" href="#/app/projects?project=${escapeHtml(row.project_id)}">Open project</a>`
      : `<button class="button button--soft" type="button" data-start-project-from-contract="${row.id}">Start project</button>`);
  }
  return actions.join(" ");
}

function renderContracts() {
  if (!contracts.length) return emptyState("No agreement drafts yet", "Create an agreement from project intake, review the total price and terms, then send it to the customer.");
  return renderTable([
    { label: "Agreement", render: (row) => `<strong>${escapeHtml(row.title)}</strong><br><small>${escapeHtml(contractSourceLabel(row))}</small>` },
    { label: "Status", render: (row) => statusPill(agreementStatusLabel(row.status), contractStatusTone(row.status)) },
    { label: "Signed by", render: (row) => escapeHtml(row.signature_name || "Not signed") },
    { label: "Action", render: renderContractActions },
  ], contracts);
}

function bindDocumentActions() {
  document.querySelectorAll("[data-edit-offer]").forEach((element) => {
    element.addEventListener("click", () => {
      const offer = offers.find((item) => item.id === element.dataset.editOffer);
      if (offer) openOfferModal(offer);
      else toast("Offer could not be opened.", "error");
    });
  });
  document.querySelectorAll("[data-send-offer]").forEach((element) => {
    element.addEventListener("click", async () => {
      const offer = offers.find((item) => item.id === element.dataset.sendOffer);
      setBusy(element, true, "Sending...");
      try {
        assertSendableAgreement(offer, offer?.project_id ? "change approval" : "approval");
        await sendEmailWithToast(
          sendOfferEmail(element.dataset.sendOffer),
          offer?.project_id ? "Change approval sent to the customer portal and emailed." : "Approval marked sent and emailed.",
          "Email was not sent. Change approval remains a draft",
        );
        await updateOffer(element.dataset.sendOffer, { status: "Sent" });
      } catch (error) {
        toast(error.message, "error");
      } finally {
        setBusy(element, false);
      }
      await loadDocuments("offers");
    });
  });
  document.querySelectorAll("[data-approve-offer]").forEach((element) => {
    element.addEventListener("click", async () => {
      try {
        await updateOffer(element.dataset.approveOffer, { status: "Approved" });
        toast("Customer approval recorded and agreement draft prepared.");
        await setDocumentsTab("contracts");
      } catch (error) {
        toast(error.message, "error");
      }
    });
  });
  document.querySelectorAll("[data-preview-offer]").forEach((element) => {
    element.addEventListener("click", () => {
      const offer = offers.find((item) => item.id === element.dataset.previewOffer);
      if (offer) openOfferPreview(offer);
    });
  });
  document.querySelectorAll("[data-copy-offer-link]").forEach((element) => {
    element.addEventListener("click", async () => {
      const offer = offers.find((item) => item.id === element.dataset.copyOfferLink);
      const url = portalUrl(portalCodeForOffer(offer || {}));
      if (!url) {
        toast("This offer needs a project with a portal code first.", "error");
        return;
      }
      try {
        await navigator.clipboard.writeText(url);
        toast("Portal link copied.");
      } catch {
        showModal("Customer portal link", `<div class="form-grid"><p>${escapeHtml(url)}</p></div>`);
      }
    });
  });
  document.querySelectorAll("[data-create-contract-from-offer]").forEach((element) => {
    element.addEventListener("click", async () => {
      const offer = offers.find((item) => item.id === element.dataset.createContractFromOffer);
      if (!offer) {
        toast("Offer could not be opened.", "error");
        return;
      }
      try {
        await createContractFromOffer(offer);
        toast("Agreement draft created from customer-approved offer.");
        await setDocumentsTab("contracts");
      } catch (error) {
        toast(error.message, "error");
      }
    });
  });
  document.querySelectorAll("[data-edit-contract]").forEach((element) => {
    element.addEventListener("click", () => {
      const contract = contracts.find((item) => item.id === element.dataset.editContract);
      if (contract) openContractModal(contract);
      else toast("Contract could not be opened.", "error");
    });
  });
  document.querySelectorAll("[data-print-contract]").forEach((element) => {
    element.addEventListener("click", () => {
      const contract = contracts.find((item) => item.id === element.dataset.printContract);
      if (contract) openContractPreview(contract);
    });
  });
  document.querySelectorAll("[data-send-contract]").forEach((element) => {
    element.addEventListener("click", async () => {
      setBusy(element, true, "Sending...");
      try {
        const contract = contracts.find((item) => item.id === element.dataset.sendContract);
        assertSendableAgreement(contract, "agreement");
        await sendEmailWithToast(
          sendContractEmail(element.dataset.sendContract),
          contract?.project_id ? "Agreement sent to the customer portal and emailed." : "Agreement marked sent and emailed.",
          "Email was not sent. Agreement remains a draft",
        );
        await sendContract(element.dataset.sendContract);
        await loadDocuments("contracts");
      } catch (error) {
        toast(error.message, "error");
      } finally {
        setBusy(element, false);
      }
    });
  });
  document.querySelectorAll("[data-copy-contract-link]").forEach((element) => {
    element.addEventListener("click", async () => {
      const contract = contracts.find((item) => item.id === element.dataset.copyContractLink);
      const url = portalUrl(contractPortalCode(contract || {}));
      if (!url) {
        toast("This contract needs a project with a portal code first.", "error");
        return;
      }
      try {
        await navigator.clipboard.writeText(url);
        toast("Portal link copied.");
      } catch {
        showModal("Customer portal link", `<div class="form-grid"><p>${escapeHtml(url)}</p></div>`);
      }
    });
  });
  document.querySelectorAll("[data-accept-contract]").forEach((element) => {
    element.addEventListener("click", () => openAcceptModal(element.dataset.acceptContract));
  });
  document.querySelectorAll("[data-start-project-from-contract]").forEach((element) => {
    element.addEventListener("click", async () => {
      setBusy(element, true, "Starting...");
      try {
        const project = await createProjectFromContract(element.dataset.startProjectFromContract);
        toast("Project workspace started from signed agreement.");
        navigate(`/app/projects?project=${project.id}`);
      } catch (error) {
        toast(error.message, "error");
      } finally {
        setBusy(element, false);
      }
    });
  });
}

function openOfferPreview(offer) {
  const customer = customerForDocument(offer);
  showModal("Agreement pricing preview", `<div class="form-grid">
    ${renderDocumentBusinessDetails(workspaceSettings || {})}
    ${renderDocumentProjectDetails(offer, customer)}
    <div class="record-meta">${statusPill(offer.status, offer.status === "Approved" ? "success" : offer.status === "Sent" ? "info" : "warning")}<span>${escapeHtml(formatMoney(offer.amount_cents, offer.currency))}</span></div>
    <h2>${escapeHtml(offer.title)}</h2>
    <div class="signature-box"><p>${escapeHtml(offer.body || "No offer body yet.")}</p></div>
    ${offer.status === "Sent" ? `<p>Use Mark approved when the customer has approved this offer.</p>` : ""}
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-modal-close>Close</button>
      <button class="button button--soft" type="button" data-offer-print-preview>Print / PDF</button>
    </div>
  </div>`);
  document.querySelector("[data-offer-print-preview]")?.addEventListener("click", () => window.print());
}

async function loadDocuments(tab = "offers") {
  const workspaceId = getSessionState().workspace?.id;
  const [allProjects, allLeads, allOffers, allContracts, settings] = await Promise.all([
    listProjects(),
    listLeads(),
    listOffers(),
    listContracts(),
    workspaceId ? getWorkspaceSettings(workspaceId).catch(() => null) : null,
  ]);
  projects = applyScopeToProjects(allProjects);
  leads = applyScopeToRecords(allLeads, allProjects);
  offers = applyScopeToRecords(allOffers, allProjects);
  contracts = applyScopeToRecords(allContracts, allProjects);
  workspaceSettings = settings;
  document.getElementById("documents-list").innerHTML = renderContracts();
  bindDocumentActions();
}

async function setDocumentsTab(tab) {
  document.querySelectorAll("[data-doc-tab]").forEach((item) => item.classList.toggle("is-active", item.dataset.docTab === tab));
  await loadDocuments("contracts");
}

function openOfferModal(offer = null, defaults = {}) {
  const isEdit = Boolean(offer?.id);
  if (!leads.length && !projects.some((project) => project.customer_id) && !offer?.lead_id && !offer?.project_id) {
    showModal("Create project intake first", `<div class="form-grid">
      <p>Agreements start from reviewed project intake. Create it manually or with AI, then draft the agreement from that scope.</p>
      <div class="module-actions">
        <button class="button button--secondary" type="button" data-modal-close>Close</button>
        <a class="button button--soft" href="#/app/leads?action=new" data-modal-close><span>New intake</span></a>
      </div>
    </div>`);
    return;
  }
  const offerId = isEdit ? offer.id : "";
  const selectedLead = offer?.lead_id || defaults.leadId || "";
  const selectedProject = offer?.project_id || defaults.projectId || "";
  showModal(isEdit ? "Edit internal pricing record" : "New agreement", `<form id="offer-form" class="form-grid">
    ${isEdit && offer ? renderOfferFlow(offer) : workflowRail(AGREEMENT_WORKFLOW_STEPS, 1, "Draft the agreement from complete intake and customer data, then review before sending.", { tone: "info", label: "Agreement workflow", className: "workflow-rail--compact" })}
    <div class="inline-alert" data-tone="info">Required before sending: linked customer with email, site address, scope, total price excl. VAT, VAT rate, priced scope, assumptions, and agreement text.</div>
    <div class="field"><label for="offer-lead">Project intake</label><select id="offer-lead" name="lead_id" ${isEdit ? "" : "required"}>${leadOptionsFor(selectedLead)}</select></div>
    <div class="field"><label for="offer-project">Project</label><small>Leave empty for a new job. Craftvoya creates a waiting portal shell for the customer signature.</small><select id="offer-project" name="project_id">${projectOptionsFor(selectedProject)}</select></div>
    <div class="field"><label for="offer-title">Agreement title</label><input id="offer-title" name="title" value="${escapeHtml(offer?.title || "")}" required></div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="offer-amount">Total price estimate excl. VAT</label><input id="offer-amount" type="text" inputmode="numeric" pattern="[0-9 .,-]*" autocomplete="off" name="amount" value="${offer?.amount_cents ? Math.round(Number(offer.amount_cents) / 100) : ""}" required></div>
      <div class="field"><label for="agreement-vat-rate">VAT rate (%)</label><input id="agreement-vat-rate" name="vat_rate" type="number" min="0" max="100" step="1" value="${escapeHtml(workspaceSettings?.default_vat_rate ?? 25)}" required></div>
    </div>
    <h3>Estimate details</h3>
    <div class="field"><label for="offer-estimate-materials">Materials and priced scope</label><textarea id="offer-estimate-materials" name="estimate_materials" ${isEdit ? "" : "required"} placeholder="Materials, quantities, subcontractors, allowances, and known unit costs"></textarea></div>
    <div class="form-grid form-grid--2">
      <div class="field"><label for="offer-estimate-labor-hours">Labor hours</label><input id="offer-estimate-labor-hours" name="estimate_labor_hours" type="number" min="0" step="1"></div>
      <div class="field"><label for="offer-estimate-labor-rate">Labor rate / hour</label><input id="offer-estimate-labor-rate" name="estimate_labor_rate" type="text" inputmode="numeric" pattern="[0-9 .,-]*" autocomplete="off" value="${escapeHtml(defaultLaborRate())}"></div>
    </div>
    <div class="field"><label for="offer-estimate-assumptions">Estimate assumptions</label><textarea id="offer-estimate-assumptions" name="estimate_assumptions" ${isEdit ? "" : "required"} placeholder="Access, demolition, waste, delivery, customer-provided materials, exclusions"></textarea></div>
    <div class="field"><label for="offer-body">Agreement text</label><textarea id="offer-body" name="body" required>${escapeHtml(offer?.body || "")}</textarea></div>
    <div class="module-actions">
      <button class="button button--soft" id="offer-ai" type="button">Generate Agreement Draft</button>
      ${button(isEdit ? "Save Pricing Record" : "Create Agreement Draft", { type: "submit", icon: isEdit ? "settings" : "plus" })}
    </div>
    <div id="offer-form-message"></div>
  </form>`);
  document.getElementById("offer-ai")?.addEventListener("click", async () => {
    const leadId = document.getElementById("offer-lead").value;
    const projectId = document.getElementById("offer-project").value;
    const project = projects.find((item) => item.id === projectId);
    const lead = leads.find((item) => item.id === leadId);
    const source = project || lead;
    if (!source) {
      toast("Choose project intake first.", "error");
      return;
    }
    const trigger = document.getElementById("offer-ai");
    const message = document.getElementById("offer-form-message");
    setBusy(trigger, true, "Generating...");
    try {
      if (message) message.innerHTML = processLoader("AI is drafting the agreement...");
      const estimate = agreementEstimateFromModal();
      const draft = await generateAgreementDraft(source, workspaceSettings || {}, estimate);
      document.getElementById("offer-title").value = draft.title || `Agreement - ${source.name}`;
      document.getElementById("offer-body").value = draft.body || draft.agreement_body || draft.summary || "";
      const amount = draftAmountValue(draft, estimate);
      if (amount) document.getElementById("offer-amount").value = amount;
      if (draft.labor_hours) document.getElementById("offer-estimate-labor-hours").value = draft.labor_hours;
      if (draft.labor_rate) document.getElementById("offer-estimate-labor-rate").value = draft.labor_rate;
      const materials = listText(draft.materials || draft.priced_items);
      if (materials) document.getElementById("offer-estimate-materials").value = materials;
      const assumptions = listText(draft.assumptions);
      if (assumptions) document.getElementById("offer-estimate-assumptions").value = assumptions;
      if (draft.vat_rate) document.getElementById("agreement-vat-rate").value = draft.vat_rate;
      if (message) message.innerHTML = `<div class="inline-alert" data-tone="success">AI draft added. Review the agreement and total price before sending it.</div>`;
    } catch (error) {
      toast(error.message, "error");
      if (message) message.innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(trigger, false);
    }
  });
  document.getElementById("offer-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      const rawValues = getFormData(event.currentTarget);
      if (!isEdit && !String(rawValues.estimate_materials || "").trim()) throw new Error("Add materials and priced scope before creating the agreement.");
      if (!isEdit && !String(rawValues.estimate_assumptions || "").trim()) throw new Error("Add estimate assumptions before creating the agreement.");
      const values = stripOfferEstimateFields(rawValues);
      const project = projects.find((item) => item.id === values.project_id);
      const lead = leads.find((item) => item.id === values.lead_id);
      if (!project && !lead) throw new Error("Choose project intake before creating this agreement.");
      if (project?.customer_id) values.customer_id = project.customer_id;
      else if (lead?.customer_id) values.customer_id = lead.customer_id;
      if (lead && !lead.customer_id && !values.customer_id) throw new Error("Link this project intake to a customer before creating the agreement.");
      if (!values.amount) {
        const calculated = calculatedEstimateTotal(agreementEstimateFromModal());
        if (calculated) values.amount = calculated;
      }
      const contract = await (isEdit ? updateOffer(offerId, values) : createAgreementFromSource(values));
      closeModal();
      toast(isEdit ? "Pricing record updated." : "Agreement draft created. Review it before sending.");
      await loadDocuments("contracts");
      if (!isEdit && contract?.id) openContractModal(contract);
    } catch (error) {
      document.getElementById("offer-form-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

function contractStatusField(contract) {
  if (contract.status === "Accepted") {
    return `<div class="field"><label>Status</label><div class="signature-box">${statusPill("Signed", "success")}</div></div>`;
  }
  return `<div class="field"><label for="contract-status">Status</label><select id="contract-status" name="status">${CONTRACT_STATUSES
    .filter((status) => status !== "Accepted")
    .map((status) => `<option ${contract.status === status ? "selected" : ""}>${status}</option>`)
    .join("")}</select></div>`;
}

function openContractPreview(contract) {
  const customer = customerForDocument(contract);
  showModal("Agreement preview", `<div class="form-grid">
    ${renderContractFlow(contract)}
    ${renderDocumentBusinessDetails(workspaceSettings || {})}
    ${renderDocumentProjectDetails(contract, customer)}
    <div class="record-meta">${statusPill(agreementStatusLabel(contract.status), contractStatusTone(contract.status))}<span>${escapeHtml(contractSourceLabel(contract))}</span></div>
    <h2>${escapeHtml(contract.title)}</h2>
    <div class="signature-box"><p>${escapeHtml(contract.body || "No agreement text yet.")}</p></div>
    ${contract.signature_name ? `<p>Accepted by ${escapeHtml(contract.signature_name)}${contract.accepted_at ? ` on ${escapeHtml(new Date(contract.accepted_at).toLocaleDateString())}` : ""}.</p>` : ""}
    <div class="module-actions">
      <button class="button button--secondary" type="button" data-modal-close>Close</button>
      <button class="button button--soft" type="button" data-contract-print-preview>Print / PDF</button>
    </div>
  </div>`);
  document.querySelector("[data-contract-print-preview]")?.addEventListener("click", () => window.print());
}

function openContractModal(contract) {
  showModal(isAddedWorkContract(contract) ? "Review amendment" : "Review agreement", `<form id="contract-form" class="form-grid">
    ${renderContractFlow(contract)}
    <div class="field"><label for="contract-title">Title</label><input id="contract-title" name="title" value="${escapeHtml(contract.title || "")}" required></div>
    ${contractStatusField(contract)}
    <div class="field"><label for="contract-body">Agreement text</label><textarea id="contract-body" name="body" required>${escapeHtml(contract.body || "")}</textarea></div>
    <div id="contract-form-message"></div>
    ${button("Save Agreement", { type: "submit", icon: "settings" })}
  </form>`);
  document.getElementById("contract-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      const values = getFormData(event.currentTarget);
      await updateContract(contract.id, values);
      closeModal();
      toast("Agreement updated.");
      await loadDocuments("contracts");
    } catch (error) {
      document.getElementById("contract-form-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

function openAcceptModal(contractId) {
  showModal("Mark agreement signed", `<form id="accept-form" class="form-grid">
    <div class="signature-box">
      <div class="field"><label for="signature-name">Signature name</label><input id="signature-name" name="signatureName" required></div>
      <label><input type="checkbox" name="accepted" value="true" required> The customer has signed or accepted this agreement outside the portal.</label>
    </div>
    <div id="accept-message"></div>
    ${button("Mark Signed", { type: "submit" })}
  </form>`);
  document.getElementById("accept-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true);
    try {
      const values = getFormData(event.currentTarget);
      await acceptContract(contractId, values.signatureName, `accepted:${Date.now()}`);
      closeModal();
      toast("Agreement marked signed.");
      await loadDocuments("contracts");
    } catch (error) {
      document.getElementById("accept-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

export async function mountOffersContracts(route) {
  document.getElementById("offer-new")?.addEventListener("click", () => openOfferModal());
  await loadDocuments("contracts").catch((error) => {
    document.getElementById("documents-list").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  });
  if (route?.query?.action === "new") {
    openOfferModal(null, { leadId: route.query.lead || "", projectId: route.query.project || "" });
  } else if (route?.query?.contract) {
    const contract = contracts.find((item) => item.id === route.query.contract);
    if (contract) openContractModal(contract);
  } else if (route?.query?.offer) {
    const offer = offers.find((item) => item.id === route.query.offer);
    const contract = offer ? contracts.find((item) => item.offer_id === offer.id) : null;
    if (contract) openContractModal(contract);
    else if (offer) openOfferModal(offer);
  }
}
