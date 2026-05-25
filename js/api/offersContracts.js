import { requireSupabase } from "../lib/supabaseClient.js";
import { getSessionState } from "../state/session.js";
import { runAiAction } from "./ai.js";
import { createProject, recordProjectActivity } from "./projects.js";

export const OFFER_STATUSES = ["Draft", "Sent", "Approved", "Rejected"];
export const CONTRACT_STATUSES = ["Draft", "Sent", "Accepted", "Archived"];

function workspaceId() {
  const id = getSessionState().workspace?.id;
  if (!id) throw new Error("Workspace access is required.");
  return id;
}

function userId() {
  return getSessionState().user?.id || null;
}

function toCents(value) {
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

function assertRecordId(id, label) {
  const value = String(id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`Select a valid ${label} before saving.`);
  }
  return value;
}

function assertRequiredId(id, label) {
  const value = String(id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(`Choose a ${label} before saving.`);
  }
  return value;
}

function optionalRecordId(id) {
  const value = String(id || "");
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : null;
}

function normalizeNullableFields(values) {
  const patch = { ...values };
  for (const key of ["project_id", "lead_id", "customer_id"]) {
    if (key in patch && (patch[key] === "" || patch[key] === undefined || patch[key] === "undefined")) patch[key] = null;
  }
  return patch;
}

function contractTitleFromOffer(offer) {
  return `Agreement: ${offer.title}`;
}

function formatDate(value) {
  return value ? new Date(value).toLocaleDateString() : "";
}

function formatCents(cents, currency = "SEK") {
  return `${currency} ${Math.round(Number(cents || 0) / 100).toLocaleString("en-US")}`;
}

function textValue(value) {
  return String(value ?? "").trim();
}

function humanList(items = []) {
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function sourceAddress(context = {}) {
  return context.project?.address || context.lead?.address || context.customer?.address || "";
}

function sourceScope(context = {}) {
  return context.project?.description || context.lead?.description || "";
}

function customerEmail(context = {}) {
  return context.customer?.email || context.project?.customers?.email || "";
}

function agreementContextIssues(context = {}) {
  const issues = [];
  if (!context.customerId || !context.customer?.id) issues.push("customer record");
  if (!textValue(customerEmail(context))) issues.push("customer email");
  if (!textValue(sourceAddress(context))) issues.push("site address");
  if (!textValue(sourceScope(context))) issues.push("work scope");
  return issues;
}

function agreementValueIssues(values = {}) {
  const issues = [];
  if (!textValue(values.title)) issues.push("agreement title");
  if (toCents(values.amount) <= 0) issues.push("total price estimate excl. VAT");
  if (!textValue(values.body)) issues.push("agreement text");
  return issues;
}

function assertAgreementReady(values = {}, context = {}) {
  const issues = [...agreementContextIssues(context), ...agreementValueIssues(values)];
  if (issues.length) throw new Error(`Add ${humanList(issues)} before creating the agreement.`);
}

function sourceDraftIssues(source = {}) {
  const customer = source.customers || {};
  const issues = [];
  if (!source.customer_id && !customer.id) issues.push("customer record");
  if (!textValue(customer.email)) issues.push("customer email");
  if (!textValue(source.address || customer.address)) issues.push("site address");
  if (!textValue(source.description)) issues.push("work scope");
  return issues;
}

function detailSection(title, rows) {
  const lines = rows
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([label, value]) => `${label}: ${value}`);
  return lines.length ? `${title}\n${lines.join("\n")}` : "";
}

function customerForProject(project = {}, fallback = {}) {
  return project.customers || fallback || {};
}

function customerForLead(lead = {}, fallback = {}) {
  return lead.customers || fallback || {};
}

function projectContextText(project = {}, customer = {}, company = {}) {
  return [
    detailSection("Contractor", [
      ["Company", company.company_name || getSessionState().workspace?.name],
      ["Org number", company.organization_number],
      ["VAT", company.vat_number],
      ["Address", company.company_address],
      ["Email", company.billing_email],
      ["Phone", company.phone],
      ["F-tax", company.f_tax_registered ? "Registered" : ""],
    ]),
    detailSection("Customer", [
      ["Name", customer.name],
      ["Email", customer.email],
      ["Phone", customer.phone],
      ["Address", customer.address],
    ]),
    detailSection("Project", [
      ["Name", project.name],
      ["Site address", project.address],
      ["Description", project.description],
      ["Start date", formatDate(project.start_date)],
      ["End date", formatDate(project.end_date)],
      ["Budget context", project.budget_cents ? formatCents(project.budget_cents) : ""],
    ]),
  ].filter(Boolean).join("\n\n");
}

function leadContextText(lead = {}, customer = {}, company = {}) {
  return [
    detailSection("Contractor", [
      ["Company", company.company_name || getSessionState().workspace?.name],
      ["Org number", company.organization_number],
      ["VAT", company.vat_number],
      ["Address", company.company_address],
      ["Email", company.billing_email],
      ["Phone", company.phone],
      ["F-tax", company.f_tax_registered ? "Registered" : ""],
    ]),
    detailSection("Customer", [
      ["Name", customer.name],
      ["Email", customer.email || lead.email],
      ["Phone", customer.phone || lead.phone],
      ["Address", customer.address || lead.address],
    ]),
    detailSection("Project intake", [
      ["Name", lead.name],
      ["Site address", lead.address],
      ["Requested work", lead.description],
      ["Budget context", lead.budget_cents ? formatCents(lead.budget_cents) : ""],
      ["Source", lead.source],
    ]),
  ].filter(Boolean).join("\n\n");
}

function documentContextText({ project = null, lead = null, customer = {}, company = {} } = {}) {
  if (project?.id) return projectContextText(project, customer, company);
  return leadContextText(lead || {}, customer, company);
}

function defaultOfferBody({ project = null, lead = null } = {}, company = {}) {
  return [
    project?.description ? `Scope\n${project.description}` : "",
    lead?.description && !project?.description ? `Scope\n${lead.description}` : "",
    project?.address ? `Site\n${project.address}` : "",
    lead?.address && !project?.address ? `Site\n${lead.address}` : "",
    company.payment_terms ? `Payment terms\n${company.payment_terms}` : "",
  ].filter(Boolean).join("\n\n");
}

function contractBodyFromOffer(offer, { project = null, lead = null, customer = {}, company = {} } = {}) {
  const amount = `${offer.currency || "SEK"} ${Math.round(Number(offer.amount_cents || 0) / 100)}`;
  return [
    "Agreement prepared for customer review.",
    documentContextText({ project, lead, customer, company }),
    detailSection("Price and terms", [
      ["Total price estimate excl. VAT", amount],
      ["Payment terms", company.payment_terms],
      ["Default VAT rate", company.default_vat_rate === 0 || company.default_vat_rate ? `${company.default_vat_rate}%` : ""],
    ]),
    `Scope and agreement terms\n${offer.body || "Review the agreed scope, assumptions, price, and terms before signing."}`,
    "Changes to scope, materials, schedule, or price must be agreed before work outside this agreement starts.",
    "Acceptance confirms the customer approves the scope, price, terms, and project details above.",
  ].filter(Boolean).join("\n\n");
}

function sourceName(context = {}) {
  return context.project?.name || context.lead?.name || context.customer?.name || "Customer work";
}

function sourceDescription(context = {}) {
  return context.project?.description || context.lead?.description || "";
}

async function ensureAgreementProject(context, values = {}) {
  if (context.projectId) return context;
  if (!context.leadId) return context;
  const project = await createProject({
    name: sourceName(context),
    customer_id: context.customerId,
    lead_id: context.leadId,
    address: values.address || context.lead?.address || context.customer?.address || "",
    budget: values.amount || (context.lead?.budget_cents ? Math.round(Number(context.lead.budget_cents) / 100) : ""),
    description: sourceDescription(context),
    status: "Waiting",
  });
  return { ...context, project, projectId: project.id };
}

async function getWorkspaceSettings() {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("settings")
    .select("*")
    .eq("workspace_id", workspaceId())
    .maybeSingle();
  if (error) throw error;
  return data || {};
}

async function getProjectForDocument(projectId) {
  const id = assertRequiredId(projectId, "project");
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("projects")
    .select("*, customers(*)")
    .eq("workspace_id", workspaceId())
    .eq("id", id)
    .single();
  if (error) throw error;
  if (!data.customer_id) throw new Error("Choose a project with a customer before creating documents.");
  return data;
}

async function getLeadForDocument(leadId) {
  const id = assertRequiredId(leadId, "project intake");
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("leads")
    .select("*, customers(*)")
    .eq("workspace_id", workspaceId())
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

async function getCustomerForDocument(customerId) {
  const id = assertRequiredId(customerId, "customer");
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("workspace_id", workspaceId())
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

async function resolveDocumentContext(values = {}, existing = {}) {
  const projectId = optionalRecordId("project_id" in values ? values.project_id : existing.project_id);
  const leadId = optionalRecordId("lead_id" in values ? values.lead_id : existing.lead_id);
  let project = null;
  let lead = null;
  let customer = null;
  let customerId = optionalRecordId("customer_id" in values ? values.customer_id : existing.customer_id);

  if (projectId) {
    project = await getProjectForDocument(projectId);
    customerId = project.customer_id;
    customer = customerForProject(project);
    if (!customer?.id) customer = null;
  }
  if (leadId) {
    lead = await getLeadForDocument(leadId);
    customerId = customerId || lead.customer_id;
    const leadCustomer = customerForLead(lead);
    if (!customer?.id && leadCustomer?.id) customer = leadCustomer;
  }
  if (!customer?.id && customerId) customer = await getCustomerForDocument(customerId);
  if (!customerId) throw new Error("Choose or create a customer before creating documents.");

  return {
    project,
    lead,
    customer,
    customerId,
    projectId: project?.id || null,
    leadId: lead?.id || project?.lead_id || null,
  };
}

async function getOfferForDocument(offerId) {
  const id = assertRequiredId(offerId, "offer");
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("offers")
    .select("*, projects(*, customers(*)), leads(*), customers(*)")
    .eq("workspace_id", workspaceId())
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

async function findContractByOfferId(offerId) {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("contracts")
    .select("*")
    .eq("workspace_id", workspaceId())
    .eq("offer_id", offerId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function listOffers() {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("offers")
    .select("*, projects(name, address, description, start_date, end_date, budget_cents, portal_access_code, customers(*)), leads(*), customers(*)")
    .eq("workspace_id", workspaceId())
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function createOffer(values) {
  const supabase = requireSupabase();
  const context = await resolveDocumentContext(values);
  assertAgreementReady(values, context);
  const company = await getWorkspaceSettings();
  const { data, error } = await supabase
    .from("offers")
    .insert({
      workspace_id: workspaceId(),
      project_id: context.projectId,
      lead_id: context.leadId,
      customer_id: context.customerId,
      title: values.title,
      body: values.body || defaultOfferBody(context, company),
      amount_cents: toCents(values.amount),
      currency: values.currency || "SEK",
      status: values.status || "Draft",
      ai_generated: Boolean(values.ai_generated),
      created_by: userId(),
    })
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.project_id, {
    title: "Change approval created",
    body: data.title,
    status: "Change",
    visible_to_customer: data.status !== "Draft",
  });
  return data;
}

export async function updateOffer(id, values) {
  const supabase = requireSupabase();
  const offerId = assertRecordId(id, "offer");
  const existing = await getOfferForDocument(offerId);
  const patch = { ...normalizeNullableFields(values), updated_at: new Date().toISOString() };
  const context = await resolveDocumentContext(patch, existing);
  patch.project_id = context.projectId;
  patch.lead_id = context.leadId;
  patch.customer_id = context.customerId;
  if ("amount" in patch) {
    patch.amount_cents = toCents(patch.amount);
    delete patch.amount;
  }
  if (patch.status === "Approved") patch.approved_at = new Date().toISOString();
  if (patch.status && patch.status !== "Approved") {
    patch.approved_at = null;
    patch.customer_approved_at = null;
    patch.customer_approved_name = null;
  }
  const shouldValidate = ["title", "body", "amount_cents"].some((key) => key in patch) || ["Sent", "Approved"].includes(patch.status);
  if (shouldValidate) {
    assertAgreementReady({
      title: "title" in patch ? patch.title : existing.title,
      body: "body" in patch ? patch.body : existing.body,
      amount: "amount_cents" in patch ? Math.round(Number(patch.amount_cents || 0) / 100) : Math.round(Number(existing.amount_cents || 0) / 100),
    }, context);
  }
  const { data, error } = await supabase
    .from("offers")
    .update(patch)
    .eq("workspace_id", workspaceId())
    .eq("id", offerId)
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.project_id, {
    title: data.status === "Approved" ? "Change approval accepted" : "Change approval updated",
    body: data.status === "Sent" ? `${data.title} is ready for the customer.` : data.title,
    status: "Change",
    visible_to_customer: data.status !== "Draft",
  });
  if (data.status === "Approved") await createContractFromOffer(data);
  return data;
}

export async function generateOfferDraft(project, company = {}, estimate = {}) {
  if (!project?.customer_id) throw new Error("Choose a customer or project intake before generating agreement pricing.");
  const isProject = "portal_access_code" in project || "progress" in project || "start_date" in project || "end_date" in project;
  const result = await runAiAction({
    action: "generate_offer",
    prompt: [
      "Create a concise contractor offer with scope, assumptions, milestones, payment terms, VAT handling, and company identity details when available.",
      "Use any supplied offer estimate inputs for materials, labor hours, labor rate, and assumptions to draft the amount and wording.",
      "Do not claim live or daily supplier prices unless explicit source data is included in the context.",
    ].join(" "),
    context: {
      project: isProject ? project : null,
      lead: isProject ? null : project,
      customer: project.customers || null,
      company,
      offer_estimate: estimate,
    },
    projectId: isProject ? project.id : null,
    leadId: isProject ? null : project.id,
    customerId: project.customer_id,
  });
  return result.output || {};
}

export async function generateAgreementDraft(source, company = {}, estimate = {}) {
  if (!source?.customer_id) throw new Error("Choose a customer or project intake before generating an agreement.");
  const issues = sourceDraftIssues(source);
  if (issues.length) throw new Error(`Add ${humanList(issues)} before generating the agreement.`);
  const isProject = "portal_access_code" in source || "progress" in source || "start_date" in source || "end_date" in source;
  const result = await runAiAction({
    action: "generate_agreement",
    prompt: [
      "Create a practical contractor agreement for customer review and signature.",
      "Use supplied estimate inputs for materials, labor hours, labor rate, VAT rate, assumptions, and total price.",
      "Return a complete agreement body with clear scope, exclusions, payment terms, VAT handling, schedule assumptions, and change rules.",
      "Do not invent supplier prices or legal claims that are not supported by the context.",
    ].join(" "),
    context: {
      project: isProject ? source : null,
      lead: isProject ? null : source,
      customer: source.customers || null,
      company,
      agreement_estimate: estimate,
    },
    projectId: isProject ? source.id : null,
    leadId: isProject ? null : source.id,
    customerId: source.customer_id,
  });
  return result.output || {};
}

export async function listContracts() {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("contracts")
    .select("*, projects(name, address, description, start_date, end_date, budget_cents, portal_access_code, customers(*)), leads(*), customers(*), offers(title, lead_id, project_id, customer_id, amount_cents, currency, body)")
    .eq("workspace_id", workspaceId())
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

async function getContractForDocument(contractId) {
  const id = assertRequiredId(contractId, "agreement");
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("contracts")
    .select("*, projects(name, address, description, start_date, end_date, budget_cents, portal_access_code, customers(*)), leads(*), customers(*), offers(title, lead_id, project_id, customer_id, amount_cents, currency, body)")
    .eq("workspace_id", workspaceId())
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

function contractReadinessIssues(contract = {}) {
  const customer = contract.projects?.customers || contract.customers || {};
  const amountCents = Number(contract.offers?.amount_cents || 0);
  const issues = [];
  if (!textValue(contract.title)) issues.push("agreement title");
  if (!textValue(contract.body)) issues.push("agreement text");
  if (!contract.project_id) issues.push("project portal shell");
  if (!contract.customer_id || !customer.id) issues.push("customer record");
  if (!textValue(customer.email)) issues.push("customer email");
  if (amountCents <= 0) issues.push("total price estimate excl. VAT");
  return issues;
}

function assertContractReady(contract = {}) {
  const issues = contractReadinessIssues(contract);
  if (issues.length) throw new Error(`Add ${humanList(issues)} before sending the agreement.`);
}

export async function createContractFromOffer(offer) {
  if (!offer?.id) throw new Error("Select an approved offer first.");
  const sourceOffer = await getOfferForDocument(offer.id);
  if (sourceOffer.status !== "Approved") throw new Error("An agreement can only be created after the pricing record is approved.");
  const existing = await findContractByOfferId(sourceOffer.id);
  if (existing) return existing;
  const context = await resolveDocumentContext(sourceOffer);
  assertAgreementReady({
    title: sourceOffer.title,
    body: sourceOffer.body,
    amount: Math.round(Number(sourceOffer.amount_cents || 0) / 100),
  }, context);
  const company = await getWorkspaceSettings();
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("contracts")
    .insert({
      workspace_id: workspaceId(),
      project_id: context.projectId,
      lead_id: context.leadId,
      customer_id: context.customerId,
      offer_id: sourceOffer.id,
      title: contractTitleFromOffer(sourceOffer),
      body: contractBodyFromOffer(sourceOffer, { ...context, company }),
      status: "Draft",
      created_by: userId(),
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") return findContractByOfferId(offer.id);
    throw error;
  }
  await recordProjectActivity(data.project_id, {
    title: "Agreement draft created",
    body: data.title,
    status: "Agreement",
    visible_to_customer: false,
  });
  return data;
}

export async function createAgreementFromSource(values) {
  const supabase = requireSupabase();
  const initialContext = await resolveDocumentContext(values);
  assertAgreementReady(values, initialContext);
  const context = await ensureAgreementProject(initialContext, values);
  const company = await getWorkspaceSettings();
  const now = new Date().toISOString();
  const title = values.title || `Agreement - ${sourceName(context)}`;
  const body = values.body || defaultOfferBody(context, company);
  const { data: offer, error } = await supabase
    .from("offers")
    .insert({
      workspace_id: workspaceId(),
      project_id: context.projectId,
      lead_id: context.leadId,
      customer_id: context.customerId,
      title,
      body,
      amount_cents: toCents(values.amount),
      currency: values.currency || "SEK",
      status: "Approved",
      approved_at: now,
      customer_approved_at: null,
      customer_approved_name: "Prepared for agreement",
      ai_generated: Boolean(values.ai_generated),
      created_by: userId(),
    })
    .select("*")
    .single();
  if (error) throw error;
  const contract = await createContractFromOffer(offer);
  if (context.leadId) {
    await supabase
      .from("leads")
      .update({ customer_id: context.customerId, status: "Converted", updated_at: now })
      .eq("workspace_id", workspaceId())
      .eq("id", context.leadId);
  }
  await recordProjectActivity(context.projectId, {
    title: "Agreement draft created",
    body: title,
    status: "Agreement",
    visible_to_customer: false,
  });
  return contract;
}

export async function createContract(values) {
  return createAgreementFromSource(values);
}

export async function updateContract(id, values) {
  const supabase = requireSupabase();
  const contractId = assertRecordId(id, "contract");
  const existing = await getContractForDocument(contractId);
  const patch = { ...normalizeNullableFields(values), updated_at: new Date().toISOString() };
  delete patch.offer_id;
  if (patch.status === "Sent" || "title" in patch || "body" in patch) {
    assertContractReady({
      ...existing,
      ...patch,
      projects: existing.projects,
      customers: existing.customers,
      leads: existing.leads,
      offers: existing.offers,
    });
  }
  const { data, error } = await supabase
    .from("contracts")
    .update(patch)
    .eq("workspace_id", workspaceId())
    .eq("id", contractId)
    .select("*")
    .single();
  if (error) throw error;
  await recordProjectActivity(data.project_id, {
    title: data.status === "Sent" ? "Agreement sent" : "Agreement updated",
    body: data.status === "Sent" ? `${data.title} is ready for signature.` : data.title,
    status: "Agreement",
    visible_to_customer: data.status === "Sent" || data.status === "Accepted",
  });
  return data;
}

export async function sendContract(id) {
  return updateContract(id, { status: "Sent" });
}

export async function acceptContract(id, signatureName, signatureData = "") {
  const supabase = requireSupabase();
  const { data, error } = await supabase
    .from("contracts")
    .update({
      status: "Accepted",
      signature_name: signatureName,
      signature_data: signatureData,
      accepted_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("workspace_id", workspaceId())
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  if (data.project_id) {
    await supabase
      .from("projects")
      .update({ status: "Active", updated_at: new Date().toISOString() })
      .eq("workspace_id", workspaceId())
      .eq("id", data.project_id)
      .eq("status", "Waiting");
  }
  await recordProjectActivity(data.project_id, {
    title: "Agreement accepted",
    body: `${signatureName} accepted ${data.title}.`,
    status: "Agreement",
    visible_to_customer: true,
  });
  return data;
}
