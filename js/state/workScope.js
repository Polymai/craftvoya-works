import { localStore } from "../lib/localStore.js";

const storeKey = "work-scope";
const allScope = Object.freeze({ type: "all", id: "", label: "All work", customerId: "" });

function normalizeScope(scope = {}) {
  const type = ["customer", "project"].includes(scope.type) ? scope.type : "all";
  if (type === "all" || !scope.id) return { ...allScope };
  return {
    type,
    id: String(scope.id),
    label: String(scope.label || (type === "customer" ? "Customer" : "Project")),
    customerId: scope.customerId ? String(scope.customerId) : "",
  };
}

export function getWorkScope() {
  return normalizeScope(localStore.get(storeKey) || allScope);
}

export function setWorkScope(scope) {
  const normalized = normalizeScope(scope);
  if (normalized.type === "all") {
    localStore.remove(storeKey);
    return normalized;
  }
  localStore.set(storeKey, normalized);
  return normalized;
}

export function clearWorkScope() {
  localStore.remove(storeKey);
  return { ...allScope };
}

export function setWorkScopeFromQuery(query = {}) {
  if (query.project) return setWorkScope({ type: "project", id: query.project, label: "Selected project" });
  if (query.customer) return setWorkScope({ type: "customer", id: query.customer, label: "Selected customer" });
  return getWorkScope();
}

export function workScopeValue(scope = getWorkScope()) {
  const normalized = normalizeScope(scope);
  return normalized.type === "all" ? "all" : `${normalized.type}:${normalized.id}`;
}

export function workScopeLabel(scope = getWorkScope()) {
  const normalized = normalizeScope(scope);
  if (normalized.type === "project") return `Project: ${normalized.label}`;
  if (normalized.type === "customer") return `Customer: ${normalized.label}`;
  return "All work";
}

export function enrichProjectScope(projects = [], scope = getWorkScope()) {
  const normalized = normalizeScope(scope);
  if (normalized.type !== "project") return normalized;
  const project = projects.find((item) => item.id === normalized.id);
  if (!project) return normalized;
  return setWorkScope({
    type: "project",
    id: project.id,
    label: project.customers?.name ? `${project.customers.name} / ${project.name}` : project.name,
    customerId: project.customer_id || "",
  });
}

function scopedCustomerId(projects = [], scope = getWorkScope()) {
  const normalized = normalizeScope(scope);
  if (normalized.type === "customer") return normalized.id;
  if (normalized.type !== "project") return "";
  if (normalized.customerId) return normalized.customerId;
  return projects.find((project) => project.id === normalized.id)?.customer_id || "";
}

export function scopedProjectIds(projects = [], scope = getWorkScope()) {
  const normalized = normalizeScope(scope);
  if (normalized.type === "project") return new Set([normalized.id]);
  if (normalized.type === "customer") {
    return new Set(projects.filter((project) => project.customer_id === normalized.id).map((project) => project.id));
  }
  return new Set(projects.map((project) => project.id));
}

export function applyScopeToProjects(projects = [], scope = getWorkScope()) {
  const normalized = normalizeScope(scope);
  if (normalized.type === "project") return projects.filter((project) => project.id === normalized.id);
  if (normalized.type === "customer") return projects.filter((project) => project.customer_id === normalized.id);
  return projects;
}

export function applyScopeToCustomers(customers = [], projects = [], scope = getWorkScope()) {
  const normalized = normalizeScope(scope);
  if (normalized.type === "customer") return customers.filter((customer) => customer.id === normalized.id);
  if (normalized.type === "project") {
    const customerId = scopedCustomerId(projects, normalized);
    return customerId ? customers.filter((customer) => customer.id === customerId) : customers;
  }
  return customers;
}

export function applyScopeToRecords(records = [], projects = [], scope = getWorkScope()) {
  const normalized = normalizeScope(scope);
  if (normalized.type === "all") return records;
  const customerId = scopedCustomerId(projects, normalized);
  const projectIds = scopedProjectIds(projects, normalized);
  return records.filter((record) => {
    if (normalized.type === "project") {
      if (record.project_id !== undefined || projectIds.has(record.id)) {
        return record.project_id === normalized.id || record.id === normalized.id;
      }
      return customerId ? record.customer_id === customerId || record.id === customerId : false;
    }
    if (record.customer_id === normalized.id || record.id === normalized.id) return true;
    return record.project_id ? projectIds.has(record.project_id) : false;
  });
}

export function defaultProjectId(projects = [], scope = getWorkScope()) {
  const normalized = normalizeScope(scope);
  if (normalized.type === "project") return normalized.id;
  if (normalized.type === "customer") return projects.find((project) => project.customer_id === normalized.id)?.id || "";
  return "";
}

export function defaultCustomerId(projects = [], scope = getWorkScope()) {
  return scopedCustomerId(projects, scope);
}
