(() => {
  "use strict";

  const STORAGE_KEYS = {
    APP_STATE: "samambaia_app_state_v1",
    AUTH: "samambaia_auth_v1",
    SESSION: "samambaia_session_v1"
  };

  const APP_VERSION = 1;

  function loadJSON(key, fallbackValue) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) {
        return clone(fallbackValue);
      }
      return JSON.parse(raw);
    } catch (_error) {
      return clone(fallbackValue);
    }
  }

  function saveJSON(key, value) {
    window.localStorage.setItem(key, JSON.stringify(value));
  }

  function removeJSON(key) {
    window.localStorage.removeItem(key);
  }

  function loadSession(key, fallbackValue) {
    try {
      const raw = window.sessionStorage.getItem(key);
      if (!raw) {
        return clone(fallbackValue);
      }
      return JSON.parse(raw);
    } catch (_error) {
      return clone(fallbackValue);
    }
  }

  function saveSession(key, value) {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  }

  function removeSession(key) {
    window.sessionStorage.removeItem(key);
  }

  function clone(value) {
    if (value == null) {
      return value;
    }
    return JSON.parse(JSON.stringify(value));
  }

  function sanitizeText(value, maxLength) {
    const limit = typeof maxLength === "number" ? maxLength : 280;
    if (typeof value !== "string") {
      return "";
    }
    return value
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, limit);
  }

  function normalizeText(value) {
    return sanitizeText(value || "", 500)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function parseAmount(value) {
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : 0;
    }
    const normalized = String(value || "").replace(",", ".").replace(/[^0-9.\-]/g, "");
    const parsed = Number.parseFloat(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function toNumber(value, fallback) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
    return fallback || 0;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function todayISO() {
    return new Date().toISOString().slice(0, 10);
  }

  function toISODate(value) {
    if (!value) {
      return "";
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return value;
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return "";
    }
    return date.toISOString().slice(0, 10);
  }

  function formatDate(value) {
    if (!value) {
      return "-";
    }
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) {
      return value;
    }
    return date.toLocaleDateString("pt-BR");
  }

  function formatCurrency(value) {
    const amount = Number.isFinite(value) ? value : 0;
    return amount.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatPercent(value) {
    const number = Number.isFinite(value) ? value : 0;
    return `${number.toFixed(1)}%`;
  }

  function addDays(isoDate, days) {
    const date = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(date.getTime())) {
      return todayISO();
    }
    date.setDate(date.getDate() + toNumber(days, 0));
    return date.toISOString().slice(0, 10);
  }

  function addPeriod(isoDate, periodicity) {
    const date = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(date.getTime())) {
      return todayISO();
    }
    if (periodicity === "weekly") {
      date.setDate(date.getDate() + 7);
    } else {
      date.setMonth(date.getMonth() + 1);
    }
    return date.toISOString().slice(0, 10);
  }

  function compareISODate(a, b) {
    if (a === b) {
      return 0;
    }
    return a < b ? -1 : 1;
  }

  function isWithinPeriod(value, from, to) {
    if (!value) {
      return false;
    }
    if (from && compareISODate(value, from) < 0) {
      return false;
    }
    if (to && compareISODate(value, to) > 0) {
      return false;
    }
    return true;
  }

  function diffDays(fromISO, toISO) {
    const fromDate = new Date(`${fromISO}T00:00:00`);
    const toDate = new Date(`${toISO}T00:00:00`);
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
      return 0;
    }
    const diffMs = toDate.getTime() - fromDate.getTime();
    return Math.floor(diffMs / 86400000);
  }

  function startOfMonth(isoDate) {
    if (!isoDate) {
      return todayISO().slice(0, 8) + "01";
    }
    return `${isoDate.slice(0, 7)}-01`;
  }

  function endOfMonth(isoDate) {
    const date = new Date(`${startOfMonth(isoDate)}T00:00:00`);
    date.setMonth(date.getMonth() + 1);
    date.setDate(0);
    return date.toISOString().slice(0, 10);
  }

  function currentMonthRange() {
    const today = todayISO();
    return {
      from: startOfMonth(today),
      to: endOfMonth(today)
    };
  }

  function daysInRange(from, to) {
    const diff = diffDays(from, to);
    return diff >= 0 ? diff + 1 : 0;
  }

  function previousRange(from, to) {
    const size = daysInRange(from, to) || 30;
    const previousTo = addDays(from, -1);
    const previousFrom = addDays(previousTo, -(size - 1));
    return {
      from: previousFrom,
      to: previousTo
    };
  }

  function parseTags(value) {
    if (!value) {
      return [];
    }
    const parts = String(value)
      .split(",")
      .map((tag) => sanitizeText(tag, 28).toLowerCase())
      .filter(Boolean);
    return uniqueStrings(parts);
  }

  function uniqueStrings(values) {
    const result = [];
    const seen = new Set();
    for (let i = 0; i < values.length; i += 1) {
      const value = sanitizeText(values[i], 80);
      const key = value.toLowerCase();
      if (!value || seen.has(key)) {
        continue;
      }
      seen.add(key);
      result.push(value);
    }
    return result;
  }

  function sumBy(list, callback) {
    let total = 0;
    for (let i = 0; i < list.length; i += 1) {
      total += toNumber(callback(list[i], i), 0);
    }
    return total;
  }

  function groupSum(list, keyFn, valueFn) {
    const map = new Map();
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const key = sanitizeText(String(keyFn(item) || ""), 120) || "Sem categoria";
      const current = map.get(key) || 0;
      map.set(key, current + toNumber(valueFn(item), 0));
    }
    return map;
  }

  function mapToSortedArray(map, limit) {
    const array = [];
    map.forEach((value, key) => {
      array.push({ key, value });
    });
    array.sort((a, b) => b.value - a.value);
    if (typeof limit === "number") {
      return array.slice(0, limit);
    }
    return array;
  }

  function clearChildren(element) {
    if (element) {
      element.replaceChildren();
    }
  }

  function createNode(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text != null) {
      node.textContent = String(text);
    }
    return node;
  }

  function setSelectOptions(selectElement, values) {
    if (!selectElement) {
      return;
    }
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < values.length; i += 1) {
      const option = document.createElement("option");
      option.value = values[i];
      option.textContent = values[i];
      fragment.appendChild(option);
    }
    selectElement.replaceChildren(fragment);
  }

  function createDownload(filename, content) {
    const blob = new Blob([content], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 300);
  }

  function readFileText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Falha ao ler arquivo"));
      reader.readAsText(file, "utf-8");
    });
  }

  async function hashSHA256(text) {
    const value = new TextEncoder().encode(String(text));
    const digest = await window.crypto.subtle.digest("SHA-256", value);
    const bytes = Array.from(new Uint8Array(digest));
    return bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function ensureArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function ensureObject(value) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value;
    }
    return {};
  }

  window.FarmUtils = {
    APP_VERSION,
    STORAGE_KEYS,
    loadJSON,
    saveJSON,
    removeJSON,
    loadSession,
    saveSession,
    removeSession,
    sanitizeText,
    normalizeText,
    parseAmount,
    toNumber,
    clamp,
    todayISO,
    toISODate,
    formatDate,
    formatCurrency,
    formatPercent,
    addDays,
    addPeriod,
    compareISODate,
    isWithinPeriod,
    diffDays,
    startOfMonth,
    endOfMonth,
    currentMonthRange,
    daysInRange,
    previousRange,
    parseTags,
    uniqueStrings,
    sumBy,
    groupSum,
    mapToSortedArray,
    clearChildren,
    createNode,
    setSelectOptions,
    createDownload,
    readFileText,
    hashSHA256,
    ensureArray,
    ensureObject,
    clone
  };
})();
