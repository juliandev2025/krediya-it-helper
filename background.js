const FORM_BASE_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSduJ1EOjgGMJ8Gc8D5mX8pCaBvhHeIuUWRlpl0ZjD0eq0eUxg/viewform";
const FORM_TAB_KEY = "krediya_form_tab_id";
const FIXED_AGENT = "Julian Quinche";
const API_BASE_URL = "https://krediya-it-helper.vercel.app";
const ALLOWED_DOMAINS = ["krediya.com.co", "stilakrediya.mx"];
const SESSION_STORAGE_KEY = "krediya_session";

const B2B_AUTHORIZED_USERS = {
  "julian.quinche@krediya.com.co": {
    role: "Administrador",
    formLabel: "Julian Quinche",
  },
  "edgar.mahecha@krediya.com.co": {
    role: "Asesor",
    formLabel: "Edgar Mahecha",
  },
  "silvana.salhab@krediya.com.co": {
    role: "Asesor",
    formLabel: "Silvana Salhab",
  },
  "sharon.bethel@krediya.com.co": {
    role: "Asesor",
    formLabel: "Sharon Bethel",
  },
  "juan.morales@krediya.com.co": {
    role: "Asesor",
    formLabel: "Juan David Morales",
  },
  "juandavid.morales@krediya.com.co": {
    role: "Asesor",
    formLabel: "Juan David Morales",
  },
  "maria.luengas@stilakrediya.mx": {
    role: "Asesor",
    formLabel: "Alexandra Luengas",
  },
};

const FORM_ENTRIES = {
  cedula: "entry.1425851583",
  pais: "entry.1779845035",
  requerimiento: "entry.2035240372",
  tiempo: "entry.2042490506",
  asesor: "entry.911698162",
  tienda: "entry.394004744",
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(() => {});
});

function buildPrefilledUrl(caso = {}, asesorLabel = FIXED_AGENT) {
  const params = new URLSearchParams({ usp: "pp_url" });

  params.set(FORM_ENTRIES.asesor, asesorLabel || FIXED_AGENT);
  if (caso.cedula) params.set(FORM_ENTRIES.cedula, caso.cedula);
  if (caso.pais) params.set(FORM_ENTRIES.pais, caso.pais);
  if (caso.requerimiento)
    params.set(FORM_ENTRIES.requerimiento, caso.requerimiento);
  if (caso.tiempo) params.set(FORM_ENTRIES.tiempo, caso.tiempo);
  if (caso.tienda) params.set(FORM_ENTRIES.tienda, caso.tienda);

  return `${FORM_BASE_URL}?${params.toString()}`;
}

async function getSavedTabId() {
  const data = await chrome.storage.local.get(FORM_TAB_KEY);
  return data[FORM_TAB_KEY] ?? null;
}

async function setSavedTabId(tabId) {
  await chrome.storage.local.set({ [FORM_TAB_KEY]: tabId });
}

async function clearSavedTabId() {
  await chrome.storage.local.remove(FORM_TAB_KEY);
}

async function findExistingFormTab() {
  const savedTabId = await getSavedTabId();

  if (savedTabId !== null) {
    try {
      const tab = await chrome.tabs.get(savedTabId);
      if (tab && tab.id) return tab;
    } catch {
      await clearSavedTabId();
    }
  }

  const matchingTabs = await chrome.tabs.query({
    url: "https://docs.google.com/forms/d/e/1FAIpQLSduJ1EOjgGMJ8Gc8D5mX8pCaBvhHeIuUWRlpl0ZjD0eq0eUxg/*",
  });

  if (matchingTabs.length > 0) {
    await setSavedTabId(matchingTabs[0].id);
    return matchingTabs[0];
  }

  return null;
}

async function openOrReuseFormTab(url) {
  const existingTab = await findExistingFormTab();

  if (existingTab) {
    const updatedTab = await chrome.tabs.update(existingTab.id, {
      url,
      active: true,
    });
    if (updatedTab?.windowId) {
      await chrome.windows.update(updatedTab.windowId, { focused: true });
    }
    return updatedTab;
  }

  const newTab = await chrome.tabs.create({ url, active: true });
  if (newTab?.id) {
    await setSavedTabId(newTab.id);
  }
  return newTab;
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const savedTabId = await getSavedTabId();
  if (savedTabId === tabId) {
    await clearSavedTabId();
  }
});

async function getAuthToken(interactive = false) {
  const result = await chrome.identity.getAuthToken({ interactive });
  return typeof result === "string" ? result : result?.token || "";
}

async function revokeAndRemoveToken(token) {
  if (!token) return;
  try {
    await chrome.identity.removeCachedAuthToken({ token });
  } catch {}
  try {
    await fetch(
      `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`,
      { method: "POST" },
    );
  } catch {}
}

async function getSessionUser() {
  const data = await chrome.storage.session.get(SESSION_STORAGE_KEY);
  return data[SESSION_STORAGE_KEY] || null;
}

async function loginWithGoogleWorkspace() {
  const token = await getAuthToken(true);
  if (!token) {
    throw new Error("No se pudo obtener el token de Google.");
  }

  const resp = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) {
    await revokeAndRemoveToken(token);
    throw new Error("No se pudo verificar la cuenta con Google.");
  }

  const info = await resp.json();
  const email = (info.email || "").toLowerCase().trim();
  const hd = (info.hd || "").toLowerCase().trim();
  const domainOk =
    info.email_verified === true &&
    ALLOWED_DOMAINS.includes(hd) &&
    ALLOWED_DOMAINS.some((domain) => email.endsWith(`@${domain}`));

  if (!domainOk) {
    await revokeAndRemoveToken(token);
    const allowedText = ALLOWED_DOMAINS.map((d) => `@${d}`).join(" o ");
    throw new Error(
      `Acceso restringido a cuentas corporativas ${allowedText}. Inicia sesión en Chrome con tu perfil corporativo.`,
    );
  }

  const authorized = B2B_AUTHORIZED_USERS[email];
  if (!authorized) {
    await revokeAndRemoveToken(token);
    throw new Error(
      `El correo ${email} no está autorizado en la lista blanca del equipo B2B.`,
    );
  }

  const sessionUser = {
    email,
    name: info.name || authorized.formLabel,
    picture: info.picture || "",
    role: authorized.role,
    formLabel: authorized.formLabel,
  };

  await chrome.storage.session.set({ [SESSION_STORAGE_KEY]: sessionUser });
  return sessionUser;
}

async function logoutGoogleWorkspace() {
  const token = await getAuthToken(false).catch(() => "");
  await revokeAndRemoveToken(token);
  await chrome.storage.session.remove(SESSION_STORAGE_KEY);
  return null;
}

async function fetchBackendWithAuth(path, options = {}, timeoutMs = 15000) {
  let token = await getAuthToken(false);
  if (!token) {
    throw new Error("Sesión expirada. Inicia sesión nuevamente con Google.");
  }
  const doFetch = async (bearer) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...(options.headers || {}),
          Authorization: `Bearer ${bearer}`,
        },
      });
    } finally {
      clearTimeout(timer);
    }
  };

  let resp = await doFetch(token);
  if (resp.status === 401 && token) {
    await chrome.identity.removeCachedAuthToken({ token }).catch(() => {});
    token = await getAuthToken(false);
    if (!token) {
      throw new Error("Sesión expirada. Inicia sesión nuevamente con Google.");
    }
    resp = await doFetch(token);
    if (resp.status === 401 && token) {
      await chrome.identity.removeCachedAuthToken({ token }).catch(() => {});
    }
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(data.error || `HTTP ${resp.status}`);
    err.status = resp.status;
    throw err;
  }
  return data;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "AUTH_LOGIN") {
    loginWithGoogleWorkspace()
      .then((user) => sendResponse({ ok: true, data: user }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "AUTH_GET_SESSION") {
    getSessionUser()
      .then((user) => sendResponse({ ok: true, data: user }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "AUTH_LOGOUT") {
    logoutGoogleWorkspace()
      .then(() => sendResponse({ ok: true, data: null }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "OPEN_PREFILLED_FORM") {
    getSessionUser()
      .then(async (user) => {
        await chrome.storage.local.set({
          krediya_last_case: {
            imei: msg.payload?.imei || "",
            cedula: msg.payload?.cedula || "",
            updatedAt: Date.now(),
          },
        });
        const url = buildPrefilledUrl(
          msg.payload,
          user?.formLabel || FIXED_AGENT,
        );
        return openOrReuseFormTab(url);
      })
      .then((tab) => sendResponse({ ok: true, tabId: tab?.id }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "CLASSIFY_WHATSAPP_CASE") {
    fetchBackendWithAuth(
      "/api/cases/classify",
      {
        method: "POST",
        body: JSON.stringify(msg.payload || {}),
      },
      12000,
    )
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err.message,
          status: err.status || null,
        }),
      );
    return true;
  }

  if (msg.type === "QUERY_CASE_BY_IMAGE") {
    fetchBackendWithAuth("/api/cases/query", {
      method: "POST",
      body: JSON.stringify(msg.payload || {}),
    })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "SEND_CASE_FEEDBACK") {
    fetchBackendWithAuth("/api/cases/feedback", {
      method: "POST",
      body: JSON.stringify(msg.payload || {}),
    })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "CREATE_CASE") {
    fetchBackendWithAuth("/api/cases", {
      method: "POST",
      body: JSON.stringify(msg.payload || {}),
    })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "UPDATE_CASE") {
    const { id, ...body } = msg.payload || {};
    fetchBackendWithAuth(`/api/cases/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (msg.type === "DELETE_CASE") {
    const { id } = msg.payload || {};
    fetchBackendWithAuth(`/api/cases/${encodeURIComponent(id)}`, {
      method: "DELETE",
    })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  sendResponse({
    ok: false,
    error: `Mensaje no soportado: ${msg?.type || "desconocido"}`,
  });
  return false;
});
