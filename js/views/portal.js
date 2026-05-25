import { acceptPortalContract, approvePortalOffer, getPortalData, getPortalFileUrl, postPortalMessage, uploadPortalFile } from "../api/projects.js";
import { button, closeModal, dateLabel, emptyState, escapeHtml, formatMoney, getFormData, loadingState, setBusy, showModal, statusPill, timeline, toast } from "../ui/components.js";

export function renderPortal(route) {
  const code = route.params?.code || "";
  return `<main class="landing portal-section customer-portal-entry">
    <section class="landing-section">
      <div class="landing-section__header">
        <div>
          <a class="brand-wordmark" href="#/"><span class="brand-wordmark__craft">Craftvoya</span><span class="brand-wordmark__works">Works</span></a>
          <h1>Project portal</h1>
        </div>
        <p>Track project progress, shared files, approvals, payments, and messages in one place.</p>
      </div>
      ${code ? `<div id="portal-data">${loadingState("Loading portal...")}</div>` : `
        <article class="card"><div class="card__body">
          <h2>Open project portal</h2>
          <p>Enter the portal code shared by your contractor.</p>
          <form id="portal-code-form" class="form-grid">
            <div class="field"><label for="portal-code">Portal code</label><input id="portal-code" name="code" required></div>
            ${button("Open Portal", { type: "submit", icon: "portal" })}
          </form>
        </div></article>`}
    </section>
  </main>`;
}

function renderPortalData(data) {
  if (!data || !data.project) return emptyState("Portal not found", "Check the code or ask the contractor for a fresh link.");
  const project = data.project;
  const companyName = portalCompanyName(data);
  const progress = clampProgress(project.progress);
  return `<div class="customer-portal">
    <div class="portal-preview customer-portal-overview">
      <article class="portal-card customer-portal-progress-card">
        <div class="record-meta">${statusPill(project.status || "Active", "info")}<span>${progress}% complete</span></div>
        <h3>${escapeHtml(project.name)}</h3>
        <p>${escapeHtml(project.description || project.address || "Active project")}</p>
        <div class="progress-bar"><span style="--progress: ${progress}%"></span></div>
        <div class="portal-card__timeline">
          ${renderPortalProgressSteps(data)}
        </div>
      </article>
      <article class="portal-card">
        <h3>Latest media</h3>
        ${renderPortalLatestMedia(data.files || [])}
      </article>
      <article class="portal-card">
        <h3>Approvals and payments</h3>
        ${renderPortalApprovalsSummary(data)}
      </article>
    </div>

    <section class="customer-portal-detail-grid" aria-label="Portal actions">
      <article class="customer-portal-panel">
        <h2>Change approvals</h2>
        ${renderPortalOffers(data.offers || [])}
      </article>
      <article class="customer-portal-panel">
        <h2>Agreements</h2>
        ${renderPortalContracts(data.contracts || [])}
      </article>
      <article class="customer-portal-panel">
        <h2>Payment requests</h2>
        ${renderPortalPayments(data.payments || [], data.payment_settings || {}, companyName)}
      </article>
    </section>

    <section class="customer-portal-activity-grid" aria-label="Project updates and messages">
      <article class="customer-portal-panel">
        <h2>Timeline</h2>
        ${timeline((data.updates || []).map((item) => ({ title: item.title, body: item.body })))}
      </article>
      <article class="customer-portal-panel portal-message-card">
        <h2>Messages</h2>
        ${renderPortalMessages(data.messages || [], companyName)}
      </article>
      <article class="customer-portal-panel">
        <h2>Send files</h2>
        ${renderPortalUploadForm()}
      </article>
    </section>
  </div>`;
}

function portalCompanyName(data = {}) {
  return data.company_name || data.settings?.company_name || data.workspace?.name || "Craftvoya Works";
}

function clampProgress(value) {
  const progress = Number(value || 0);
  return Number.isFinite(progress) ? Math.min(100, Math.max(0, Math.round(progress))) : 0;
}

function compactDateLabel(value, fallback = "Pending") {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "Today";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
}

function portalStepMeta(update) {
  const status = String(update.status || "");
  const title = String(update.title || "");
  if (/done|complete/i.test(`${status} ${title}`)) return "Done";
  return compactDateLabel(update.created_at, "Update");
}

function renderPortalProgressSteps(data) {
  const project = data.project || {};
  const updates = (data.updates || []).slice(0, 3).map((update) => ({
    title: update.title || "Project update",
    meta: portalStepMeta(update),
  }));
  const fallback = [
    { title: project.start_date ? "Project started" : "Project workspace opened", meta: compactDateLabel(project.start_date || project.created_at, "Started") },
    { title: `${clampProgress(project.progress)}% progress recorded`, meta: "Current" },
    { title: "Next visible update", meta: "Pending" },
  ];
  const steps = updates.length ? updates : fallback;
  return steps.map((step) => `<div class="portal-step"><span>${escapeHtml(step.title)}</span><span>${escapeHtml(step.meta)}</span></div>`).join("");
}

function renderPortalLatestMedia(files) {
  const visibleFiles = files.slice(0, 3);
  if (!visibleFiles.length) {
    return `<p>Before/after galleries, documents, and project media will appear here when shared by the contractor.</p>`;
  }
  return `<p>Customer-visible photos, documents, and project media stay tied to this project.</p>
    <div class="portal-media-grid">
      ${visibleFiles.map((file, index) => renderPortalMediaItem(file, index)).join("")}
    </div>`;
}

function portalMediaKey(file, index = 0) {
  return String(file?.id || file?.storage_path || `${file?.file_name || "file"}-${index}`);
}

function isPortalImageFile(file = {}) {
  const type = String(file.file_type || "").toLowerCase();
  const path = String(file.storage_path || file.file_name || "").toLowerCase();
  return type.startsWith("image/") || /\.(png|jpe?g|webp|gif|avif)$/i.test(path);
}

function renderPortalMediaItem(file, index) {
  const key = portalMediaKey(file, index);
  const name = file.file_name || "Project file";
  const meta = `${file.category || "File"} - ${compactDateLabel(file.created_at, "Shared")}`;
  if (isPortalImageFile(file)) {
    return `<article class="portal-media-card portal-media-card--image">
      <button class="portal-media-card__preview" type="button" data-open-portal-file="${escapeHtml(key)}" aria-label="View ${escapeHtml(name)}">
        <span class="portal-media-card__thumb" data-portal-media-key="${escapeHtml(key)}"><span>Image</span></span>
      </button>
      <div class="portal-media-card__body">
        <strong>${escapeHtml(name)}</strong>
        <small>${escapeHtml(meta)}</small>
      </div>
    </article>`;
  }
  return `<article class="portal-media-card portal-media-card--file">
    <span class="portal-media-card__file-dot" aria-hidden="true"></span>
    <div class="portal-media-card__body">
      <strong>${escapeHtml(name)}</strong>
      <small>${escapeHtml(meta)}</small>
    </div>
    <button class="button button--secondary" type="button" data-open-portal-file="${escapeHtml(key)}">Open</button>
  </article>`;
}

function renderPortalApprovalsSummary(data) {
  const offers = (data.offers || []).filter((offer) => offer.status === "Sent");
  const contracts = data.contracts || [];
  const payments = data.payments || [];
  const pendingOffers = offers.length;
  const pendingContracts = contracts.filter((contract) => contract.status === "Sent").length;
  const acceptedContracts = contracts.filter((contract) => contract.status === "Accepted").length;
  const openPayments = payments.filter((payment) => !["Paid", "Canceled"].includes(payment.status)).length;
  const requestedAmount = payments.reduce((sum, payment) => sum + Number(payment.amount_cents || 0), 0);
  return `<p>Agreements, change approvals, deposits, and invoice-light payment requests stay visible in one place.</p>
    <div class="customer-portal-list">
      <div class="customer-portal-list-item">
        <span></span>
        <strong>${pendingOffers} change approval${pendingOffers === 1 ? "" : "s"} waiting</strong>
        <small>Added work only</small>
      </div>
      <div class="customer-portal-list-item">
        <span></span>
        <strong>${pendingContracts} agreement${pendingContracts === 1 ? "" : "s"} ready</strong>
        <small>${acceptedContracts} signed</small>
      </div>
      <div class="customer-portal-list-item">
        <span></span>
        <strong>${openPayments} payment${openPayments === 1 ? "" : "s"} open</strong>
        <small>${formatMoney(requestedAmount)} requested</small>
      </div>
    </div>`;
}

async function hydratePortalMedia(files = []) {
  const fileByKey = new Map(files.map((file, index) => [portalMediaKey(file, index), file]));
  const thumbnails = Array.from(document.querySelectorAll("[data-portal-media-key]"));
  await Promise.all(thumbnails.map(async (thumbnail) => {
    const file = fileByKey.get(thumbnail.dataset.portalMediaKey);
    if (!file) return;
    try {
      const url = await getPortalFileUrl(file);
      thumbnail.style.backgroundImage = `url("${url}")`;
      thumbnail.classList.add("portal-media-card__thumb--loaded");
      const openButton = thumbnail.closest(".portal-media-card")?.querySelector("[data-open-portal-file]");
      if (openButton) openButton.dataset.portalFileUrl = url;
    } catch {
      thumbnail.closest(".portal-media-card")?.classList.add("portal-media-card--unavailable");
    }
  }));
}

function showPortalFile(file, url) {
  if (isPortalImageFile(file)) {
    showModal(file.file_name || "Project image", `<div class="portal-media-lightbox">
      <img class="portal-media-lightbox__image" src="${escapeHtml(url)}" alt="${escapeHtml(file.file_name || "Project image")}">
      <div class="portal-media-lightbox__meta">
        <span>${escapeHtml(file.category || "Project media")}</span>
        <a class="button button--secondary" href="${escapeHtml(url)}" target="_blank" rel="noopener"><span>Open original</span></a>
      </div>
    </div>`);
    return;
  }
  window.open(url, "_blank", "noopener");
}

function bindPortalMediaActions(files = []) {
  const fileByKey = new Map(files.map((file, index) => [portalMediaKey(file, index), file]));
  document.querySelectorAll("[data-open-portal-file]").forEach((element) => {
    element.addEventListener("click", async () => {
      const file = fileByKey.get(element.dataset.openPortalFile);
      if (!file) return;
      try {
        const url = element.dataset.portalFileUrl || await getPortalFileUrl(file);
        showPortalFile(file, url);
      } catch (error) {
        toast(error.message, "error");
      }
    });
  });
}

function portalMessageRole(message) {
  return message.sender_role === "customer" ? "customer" : "team";
}

function portalSenderLabel(message, companyName) {
  return portalMessageRole(message) === "customer" ? "You" : companyName;
}

function renderPortalMessages(messages, companyName = "Craftvoya Works") {
  const form = renderPortalMessageForm();
  if (!messages.length) return `${emptyState("No messages yet", "Send a message or wait for contractor updates.")}${form}`;
  const sorted = [...messages].sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
  const hasCustomerReply = sorted.some((message) => portalMessageRole(message) === "customer");
  return `<div class="chat-list portal-chat${hasCustomerReply ? "" : " portal-chat--updates"}">${sorted.map((message) => {
    const role = portalMessageRole(message);
    return `<article class="message portal-message" data-role="${escapeHtml(role)}">
      <div class="message__head">
        <strong>${escapeHtml(portalSenderLabel(message, companyName))}</strong>
        <small>${dateLabel(message.created_at)}</small>
      </div>
      <p>${escapeHtml(message.body)}</p>
    </article>`;
  }).join("")}</div>${form}`;
}

function renderPortalMessageForm() {
  return `<form id="portal-message-form" class="form-grid portal-action-form">
    <div class="field">
      <label for="portal-message-body">Message</label>
      <textarea id="portal-message-body" name="body" rows="4" maxlength="4000" required></textarea>
    </div>
    <div id="portal-message-form-status"></div>
    ${button("Send message", { type: "submit", icon: "message" })}
  </form>`;
}

function renderPortalUploadForm() {
  return `<form id="portal-file-form" class="form-grid portal-action-form">
    <div class="field">
      <label for="portal-file-input">Image or file</label>
      <input id="portal-file-input" name="file" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,application/pdf,text/plain" required>
      <small>Images, PDF, MP4 video, and plain text files up to 50 MB.</small>
    </div>
    <div class="field">
      <label for="portal-file-notes">Note</label>
      <textarea id="portal-file-notes" name="notes" rows="3" maxlength="2000"></textarea>
    </div>
    <div id="portal-file-form-status"></div>
    ${button("Upload file", { type: "submit", icon: "upload" })}
  </form>`;
}

function renderPortalOffers(offers) {
  const visibleOffers = offers.filter((offer) => offer.status === "Sent");
  if (!visibleOffers.length) return emptyState("No change approvals waiting", "Added work or changed cost approvals from your contractor will appear here.");
  return `<div class="dashboard-list">${visibleOffers.map((offer) => `<article class="record-card">
    <div class="record-meta">${statusPill(offer.status, offer.status === "Approved" ? "success" : "warning")}<span>${escapeHtml(formatMoney(offer.amount_cents, offer.currency))}</span></div>
    <h3>${escapeHtml(offer.title)}</h3>
    <p>${escapeHtml(offer.body || "Review the added work and approve when it matches the agreed scope and cost.")}</p>
    ${button("Approve change", { variant: "soft", data: `data-approve-portal-offer="${escapeHtml(offer.id)}"` })}
  </article>`).join("")}</div>`;
}

function renderPortalContracts(contracts) {
  if (!contracts.length) return emptyState("No agreements for signing", "Agreements ready for signature will appear here.");
  return `<div class="dashboard-list">${contracts.map((contract) => `<article class="record-card">
    <div class="record-meta">${statusPill(contract.status, contract.status === "Accepted" ? "success" : "warning")}<span>${dateLabel(contract.accepted_at || contract.created_at)}</span></div>
    <h3>${escapeHtml(contract.title)}</h3>
    <p>${escapeHtml(contract.body || "Review the agreement before signing.")}</p>
    ${contract.status === "Accepted"
      ? `<small>Signed${contract.signature_name ? ` by ${escapeHtml(contract.signature_name)}` : ""}.</small>`
      : `<div class="module-actions">
          ${button("Sign agreement", { variant: "soft", data: `data-accept-portal-contract="${escapeHtml(contract.id)}"` })}
          ${button("Request changes", { variant: "secondary", data: `data-request-contract-change="${escapeHtml(contract.id)}"` })}
        </div>`}
  </article>`).join("")}</div>`;
}

function paymentTone(status) {
  if (status === "Paid") return "success";
  if (status === "Overdue" || status === "Canceled") return "danger";
  if (status === "Draft") return "info";
  return "warning";
}

function renderPaymentInstructions(settings = {}, companyName = "the contractor") {
  const methods = [
    settings.swish_number ? `<li><strong>Swish</strong><span>${escapeHtml(settings.swish_number)}</span></li>` : "",
    settings.bankgiro ? `<li><strong>Bankgiro</strong><span>${escapeHtml(settings.bankgiro)}</span></li>` : "",
    settings.iban ? `<li><strong>IBAN</strong><span>${escapeHtml(settings.iban)}</span></li>` : "",
  ].filter(Boolean).join("");
  const companyDetails = [
    settings.organization_number ? `<li><strong>Org number</strong><span>${escapeHtml(settings.organization_number)}</span></li>` : "",
    settings.vat_number ? `<li><strong>VAT</strong><span>${escapeHtml(settings.vat_number)}</span></li>` : "",
    settings.company_address ? `<li><strong>Address</strong><span>${escapeHtml(settings.company_address)}</span></li>` : "",
    settings.billing_email ? `<li><strong>Billing email</strong><span>${escapeHtml(settings.billing_email)}</span></li>` : "",
    settings.phone ? `<li><strong>Phone</strong><span>${escapeHtml(settings.phone)}</span></li>` : "",
    settings.website ? `<li><strong>Website</strong><span>${escapeHtml(settings.website)}</span></li>` : "",
    settings.f_tax_registered ? `<li><strong>F-tax</strong><span>Registered</span></li>` : "",
  ].filter(Boolean).join("");
  if (!methods && !settings.payment_instructions) {
    return `<div class="inline-alert">Payment details from ${escapeHtml(companyName)} are not configured yet. Confirm account details with the contractor before paying.</div>`;
  }
  return `<article class="record-card portal-payment-instructions">
    <div class="record-meta">${statusPill("Pay to", "info")}<span>${escapeHtml(settings.payment_terms || "Payment terms by agreement")}</span></div>
    <h3>${escapeHtml(companyName)}</h3>
    ${methods ? `<ul>${methods}</ul>` : ""}
    ${companyDetails ? `<ul class="portal-business-details">${companyDetails}</ul>` : ""}
    ${settings.payment_instructions ? `<p>${escapeHtml(settings.payment_instructions)}</p>` : ""}
  </article>`;
}

function renderPortalPayments(payments, settings, companyName) {
  if (!payments.length) return emptyState("No payment requests", `${companyName} will add payment requests here when money is due.`);
  return `<div class="dashboard-list">
    ${renderPaymentInstructions(settings, companyName)}
    ${payments.map((payment) => `<article class="record-card">
      <div class="record-meta">${statusPill(payment.status, paymentTone(payment.status))}<span>${dateLabel(payment.due_date || payment.created_at)}</span></div>
      <h3>${escapeHtml(payment.title)}</h3>
      <p>${escapeHtml(formatMoney(payment.amount_cents, payment.currency))}${payment.invoice_number ? ` - invoice ${escapeHtml(payment.invoice_number)}` : ""}</p>
      ${payment.notes ? `<small>${escapeHtml(payment.notes)}</small>` : ""}
    </article>`).join("")}
  </div>`;
}

function bindPortalOfferActions(code) {
  document.querySelectorAll("[data-approve-portal-offer]").forEach((element) => {
    element.addEventListener("click", () => {
      const offerId = element.dataset.approvePortalOffer;
      showModal("Approve change", `<form id="portal-offer-approval-form" class="form-grid">
        <p>This approval is sent to the contractor and marks the added work or changed cost as approved.</p>
        <div class="field"><label for="portal-customer-name">Your name</label><input id="portal-customer-name" name="customer_name" required></div>
        <label><input type="checkbox" name="accepted" value="true" required> I approve this change and the described scope or cost.</label>
        <div id="portal-offer-approval-message"></div>
        ${button("Approve Change", { type: "submit", icon: "offers" })}
      </form>`);
      document.getElementById("portal-offer-approval-form")?.addEventListener("submit", async (event) => {
        event.preventDefault();
        const submitter = event.currentTarget.querySelector("button[type='submit']");
        setBusy(submitter, true, "Approving...");
        try {
          const values = getFormData(event.currentTarget);
          await approvePortalOffer(code, offerId, values.customer_name);
          closeModal();
          toast("Change approved. An agreement amendment was created for contractor review.");
          await loadPortal(code);
        } catch (error) {
          document.getElementById("portal-offer-approval-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
        } finally {
          setBusy(submitter, false);
        }
      });
    });
  });
}

function bindPortalContractActions(code) {
  document.querySelectorAll("[data-accept-portal-contract]").forEach((element) => {
    element.addEventListener("click", () => {
      const contractId = element.dataset.acceptPortalContract;
      showModal("Sign agreement", `<form id="portal-contract-acceptance-form" class="form-grid">
        <p>This signature is sent to the contractor and marks the agreement as signed.</p>
        <div class="field"><label for="portal-contract-customer-name">Your name</label><input id="portal-contract-customer-name" name="customer_name" required></div>
        <label><input type="checkbox" name="accepted" value="true" required> I accept and sign this agreement.</label>
        <div id="portal-contract-acceptance-message"></div>
        ${button("Sign Agreement", { type: "submit", icon: "offers" })}
      </form>`);
      document.getElementById("portal-contract-acceptance-form")?.addEventListener("submit", async (event) => {
        event.preventDefault();
        const submitter = event.currentTarget.querySelector("button[type='submit']");
        setBusy(submitter, true, "Accepting...");
        try {
          const values = getFormData(event.currentTarget);
          await acceptPortalContract(code, contractId, values.customer_name);
          closeModal();
          toast("Agreement signed.");
          await loadPortal(code);
        } catch (error) {
          document.getElementById("portal-contract-acceptance-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
        } finally {
          setBusy(submitter, false);
        }
      });
    });
  });
  document.querySelectorAll("[data-request-contract-change]").forEach((element) => {
    element.addEventListener("click", () => {
      showModal("Request changes", `<form id="portal-contract-change-form" class="form-grid">
        <p>Send the contractor what needs to change before you sign.</p>
        <input type="hidden" name="contract_id" value="${escapeHtml(element.dataset.requestContractChange || "")}">
        <div class="field"><label for="portal-change-name">Your name</label><input id="portal-change-name" name="customer_name" required></div>
        <div class="field"><label for="portal-change-body">Requested changes</label><textarea id="portal-change-body" name="body" required placeholder="Describe what should be changed in the agreement."></textarea></div>
        <div id="portal-contract-change-message"></div>
        ${button("Send request", { type: "submit", icon: "message" })}
      </form>`);
      document.getElementById("portal-contract-change-form")?.addEventListener("submit", async (event) => {
        event.preventDefault();
        const submitter = event.currentTarget.querySelector("button[type='submit']");
        setBusy(submitter, true, "Sending...");
        try {
          const values = getFormData(event.currentTarget);
          const body = [
            "Agreement change request",
            values.customer_name ? `From: ${values.customer_name}` : "",
            values.contract_id ? `Agreement id: ${values.contract_id}` : "",
            values.body,
          ].filter(Boolean).join("\n\n");
          await postPortalMessage(code, { body });
          closeModal();
          toast("Change request sent.");
          await loadPortal(code);
        } catch (error) {
          document.getElementById("portal-contract-change-message").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
        } finally {
          setBusy(submitter, false);
        }
      });
    });
  });
}

function bindPortalMessageForm(code) {
  document.getElementById("portal-message-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitter = event.currentTarget.querySelector("button[type='submit']");
    setBusy(submitter, true, "Sending...");
    try {
      const values = getFormData(event.currentTarget);
      await postPortalMessage(code, values.body);
      toast("Message sent.");
      await loadPortal(code);
    } catch (error) {
      document.getElementById("portal-message-form-status").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

function bindPortalFileForm(code, project) {
  document.getElementById("portal-file-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitter = form.querySelector("button[type='submit']");
    const file = form.elements.file?.files?.[0];
    setBusy(submitter, true, "Uploading...");
    try {
      const values = getFormData(form);
      await uploadPortalFile(code, project, file, { notes: values.notes });
      toast("File uploaded.");
      await loadPortal(code);
    } catch (error) {
      document.getElementById("portal-file-form-status").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
    } finally {
      setBusy(submitter, false);
    }
  });
}

async function loadPortal(code) {
  const data = await getPortalData(code);
  document.getElementById("portal-data").innerHTML = renderPortalData(data);
  const files = data?.files || [];
  bindPortalMediaActions(files);
  await hydratePortalMedia(files);
  bindPortalOfferActions(code);
  bindPortalContractActions(code);
  bindPortalMessageForm(code);
  bindPortalFileForm(code, data?.project || {});
}

export function mountPortal(route) {
  document.getElementById("portal-code-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get("code");
    window.location.hash = `#/portal/${encodeURIComponent(code)}`;
  });
  const code = route.params?.code;
  if (!code) return;
  loadPortal(code).catch((error) => {
    document.getElementById("portal-data").innerHTML = `<div class="inline-alert">${escapeHtml(error.message)}</div>`;
  });
}
