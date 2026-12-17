const FORM_BASE_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSduJ1EOjgGMJ8Gc8D5mX8pCaBvhHeIuUWRlpl0ZjD0eq0eUxg/viewform";
const FORM_TAB_KEY = "krediya_form_tab_id_julian";
const FIXED_AGENT = "Julian Quinche";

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

function buildPrefilledUrl(caso = {}) {
  const params = new URLSearchParams({ usp: "pp_url" });

  params.set(FORM_ENTRIES.asesor, FIXED_AGENT);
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

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "OPEN_PREFILLED_FORM") {
    const url = buildPrefilledUrl(msg.payload);
    openOrReuseFormTab(url)
      .then((tab) => sendResponse({ ok: true, tabId: tab?.id }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});
