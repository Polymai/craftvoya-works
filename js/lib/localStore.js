import { appStorageKey } from "../config/runtime.js";

function read(storage, key) {
  const raw = storage.getItem(appStorageKey(key));
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (value && value.expiresAt && Date.now() > value.expiresAt) {
      storage.removeItem(appStorageKey(key));
      return null;
    }
    return value ? value.data : null;
  } catch {
    return raw;
  }
}

function write(storage, key, data, ttlMs) {
  const payload = {
    data,
    expiresAt: ttlMs ? Date.now() + ttlMs : null,
  };
  storage.setItem(appStorageKey(key), JSON.stringify(payload));
}

function remove(storage, key) {
  storage.removeItem(appStorageKey(key));
}

export const localStore = Object.freeze({
  get: (key) => read(window.localStorage, key),
  set: (key, value, ttlMs) => write(window.localStorage, key, value, ttlMs),
  remove: (key) => remove(window.localStorage, key),
});

export const sessionStore = Object.freeze({
  get: (key) => read(window.sessionStorage, key),
  set: (key, value, ttlMs) => write(window.sessionStorage, key, value, ttlMs),
  remove: (key) => remove(window.sessionStorage, key),
});
