const els = {
  pais: document.getElementById("pais"),
  cedula: document.getElementById("cedula"),
  requerimiento: document.getElementById("requerimiento"),
  tiempo: document.getElementById("tiempo"),
  tienda: document.getElementById("tienda"),
  btnExtraer: document.getElementById("btn-extraer"),
  btnInmediato: document.getElementById("btn-inmediato"),
  btnCargar: document.getElementById("btn-cargar"),
  btnLimpiar: document.getElementById("btn-limpiar"),
  btnResetHoy: document.getElementById("btn-reset-hoy"),
  btnResetTotal: document.getElementById("btn-reset-total"),
  countToday: document.getElementById("count-today"),
  countTotal: document.getElementById("count-total"),
  status: document.getElementById("status"),
  apiKey: document.getElementById("api-key"),
};

const COUNTER_STORAGE_KEY = "krediya_case_counter_julian";
const API_KEY_STORAGE_KEY = "gemini_api_key";
let lastIncrementSignature = "";
let lastIncrementAt = 0;

const VALID_REQUERIMIENTOS = [
  "Desbloqueo",
  "Cambio De Numero",
  "Calendario De Pagos",
  "Estado de cuenta",
  "Paz y salvo",
  "Pago total Anticipado",
  "Cambio de Imei y enrolamiento",
  "Acuerdo de pago",
  "Bloqueo por robo/perdida",
  "Registro de pago",
  "Formateos",
  "Código OTP",
  "Consulta Cambio Por Garantía",
  "Soporte de venta (Plataforma)",
  "Recompra",
  "Cargue Éxito",
  "Soporte enrolamiento Laptop",
  "Revision de credito",
  "Numero De Cliente y Contrato",
  "Soporte de ventas (Enrolamiento)",
  "Prorroga Otorgada",
  "Prorroga Rechazada",
  "Devoluciones",
  "Eliminación de Equipos",
  "Actualización de datos",
  "Error Registro KrdYA",
  "Venta Manual Claro",
  "Apoyo PQR",
];

function getLocalDateKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function renderCounter(counter) {
  if (els.countToday) els.countToday.textContent = String(counter.today ?? 0);
  if (els.countTotal) els.countTotal.textContent = String(counter.total ?? 0);
}

async function getNormalizedCounter() {
  const todayKey = getLocalDateKey();
  const stored = await chrome.storage.local.get(COUNTER_STORAGE_KEY);
  const raw = stored[COUNTER_STORAGE_KEY] || {};

  const total = Number.isFinite(raw.total) ? raw.total : 0;
  const today =
    raw.date === todayKey && Number.isFinite(raw.today) ? raw.today : 0;

  const normalized = { date: todayKey, today, total };
  if (raw.date !== todayKey || raw.today !== today || raw.total !== total) {
    await chrome.storage.local.set({ [COUNTER_STORAGE_KEY]: normalized });
  }
  return normalized;
}

async function incrementCounter(payload) {
  const signature = `${payload.cedula}|${payload.requerimiento}|${payload.tienda}`;
  const now = Date.now();

  if (
    signature !== "||" &&
    signature === lastIncrementSignature &&
    now - lastIncrementAt < 10000
  ) {
    return getNormalizedCounter();
  }

  const current = await getNormalizedCounter();
  const updated = {
    date: getLocalDateKey(),
    today: current.today + 1,
    total: current.total + 1,
  };

  await chrome.storage.local.set({ [COUNTER_STORAGE_KEY]: updated });
  lastIncrementSignature = signature;
  lastIncrementAt = now;
  renderCounter(updated);
  return updated;
}

function setStatus(msg) {
  if (els.status) {
    els.status.textContent = msg;
  }
}

function setBusy(busy) {
  els.btnExtraer.disabled = busy;
  els.btnInmediato.disabled = busy;
  els.btnCargar.disabled = busy;
  els.btnLimpiar.disabled = busy;
}

function normalizeStr(v) {
  return (v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function matchRequerimiento(candidate) {
  if (!candidate) return "";
  const norm = normalizeStr(candidate);
  const exact = VALID_REQUERIMIENTOS.find((r) => normalizeStr(r) === norm);
  if (exact) return exact;
  const partial = VALID_REQUERIMIENTOS.find(
    (r) => normalizeStr(r).includes(norm) || norm.includes(normalizeStr(r)),
  );
  return partial || "";
}

async function getActiveWhatsappTab() {
  const [activeTab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });
  if (activeTab?.url?.startsWith("https://web.whatsapp.com/")) {
    return activeTab;
  }
  const waTabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  return waTabs[0] || null;
}

async function extractFromWhatsapp() {
  const tab = await getActiveWhatsappTab();
  if (!tab?.id) {
    throw new Error("No hay ninguna pestaña de WhatsApp Web abierta.");
  }

  let res = null;
  try {
    res = await chrome.tabs.sendMessage(tab.id, {
      type: "EXTRACT_WHATSAPP_DATA",
    });
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["whatsapp-content.js"],
    });
    res = await chrome.tabs.sendMessage(tab.id, {
      type: "EXTRACT_WHATSAPP_DATA",
    });
  }

  if (!res?.ok) {
    throw new Error("No se pudo extraer contexto de WhatsApp Web.");
  }
  return res;
}

async function analyzeWithGemini(apiKey, waData) {
  const prompt = `Eres un asistente de soporte IT en KrediYA. Analiza el siguiente contexto de WhatsApp Web y devuelve SOLO un JSON válido con las claves:
- "cedula": número de cédula/documento del cliente (solo dígitos, o "" si no aparece; NO confundir con IMEI de 14-16 dígitos ni celular colombiano de 10 dígitos que empieza por 3)
- "requerimiento": exactamente una de estas opciones: ${JSON.stringify(VALID_REQUERIMIENTOS)} (o "" si no es claro)
- "pais": "Colombia", "Ecuador" o "México" (por defecto "Colombia" si no se indica otro)
- "tienda": nombre de la tienda o del chat si aplica

Chat: ${waData.chatTitle || ""}
Texto principal:
${waData.primaryText || ""}

Contexto:
${waData.contextText || ""}`;

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    },
  );

  if (!resp.ok) {
    throw new Error(`Gemini HTTP ${resp.status}`);
  }

  const data = await resp.json();
  const rawText =
    data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "{}";
  return JSON.parse(rawText);
}

function applyExtractedData(waData, aiData = null) {
  const cedula = aiData?.cedula || waData?.extracted?.cedula || "";
  const reqCandidate =
    aiData?.requerimiento || waData?.extracted?.requerimientoHint || "";
  const matchedReq = matchRequerimiento(reqCandidate);
  const tienda = aiData?.tienda || waData?.chatTitle || "";
  const pais = aiData?.pais || "";

  if (cedula) els.cedula.value = cedula;
  if (matchedReq) els.requerimiento.value = matchedReq;
  if (tienda) els.tienda.value = tienda;
  if (["Colombia", "Ecuador", "México"].includes(pais)) {
    els.pais.value = pais;
  }
}

async function captureCase() {
  setStatus("Capturando datos de WhatsApp Web...");
  const waData = await extractFromWhatsapp();
  const apiKey = (els.apiKey.value || "").trim();

  let aiData = null;
  if (apiKey && (waData.primaryText || waData.contextText)) {
    setStatus("Analizando caso con Gemini...");
    try {
      aiData = await analyzeWithGemini(apiKey, waData);
    } catch (err) {
      setStatus(`Captura local lista (Gemini omitido: ${err.message}).`);
    }
  }

  applyExtractedData(waData, aiData);
  setStatus(
    `Caso capturado (${waData.source || "whatsapp"}). Revisa y carga en el formulario.`,
  );
  return waData;
}

async function loadIntoForm() {
  const payload = {
    pais: els.pais.value,
    tiempo: els.tiempo.value,
    cedula: els.cedula.value.trim(),
    requerimiento: els.requerimiento.value,
    tienda: els.tienda.value.trim(),
  };

  setStatus("Abriendo formulario prellenado...");
  const res = await chrome.runtime.sendMessage({
    type: "OPEN_PREFILLED_FORM",
    payload,
  });

  if (!res?.ok) {
    throw new Error(res?.error || "No se pudo abrir el formulario.");
  }

  await incrementCounter(payload);
  setStatus("Formulario cargado (sin enviar). Revisa y envía manualmente.");
}

function clearFormFields() {
  els.cedula.value = "";
  els.tienda.value = "";
  els.pais.value = "Colombia";
  els.tiempo.value = "10 min";
  els.requerimiento.selectedIndex = 0;
  setStatus("Campos limpiados.");
}

els.btnExtraer.addEventListener("click", async () => {
  setBusy(true);
  try {
    await captureCase();
  } catch (err) {
    setStatus(`Error: ${err.message}`);
  } finally {
    setBusy(false);
  }
});

els.btnInmediato.addEventListener("click", async () => {
  setBusy(true);
  try {
    await captureCase();
    await loadIntoForm();
  } catch (err) {
    setStatus(`Error: ${err.message}`);
  } finally {
    setBusy(false);
  }
});

els.btnCargar.addEventListener("click", async () => {
  setBusy(true);
  try {
    await loadIntoForm();
  } catch (err) {
    setStatus(`Error: ${err.message}`);
  } finally {
    setBusy(false);
  }
});

els.btnLimpiar.addEventListener("click", () => {
  clearFormFields();
});

els.btnResetHoy.addEventListener("click", async () => {
  const current = await getNormalizedCounter();
  const updated = { ...current, date: getLocalDateKey(), today: 0 };
  await chrome.storage.local.set({ [COUNTER_STORAGE_KEY]: updated });
  renderCounter(updated);
});

els.btnResetTotal.addEventListener("click", async () => {
  const updated = { date: getLocalDateKey(), today: 0, total: 0 };
  await chrome.storage.local.set({ [COUNTER_STORAGE_KEY]: updated });
  renderCounter(updated);
});

els.apiKey.addEventListener("input", async () => {
  await chrome.storage.local.set({
    [API_KEY_STORAGE_KEY]: els.apiKey.value.trim(),
  });
});

(async function init() {
  const [counter, storedKey] = await Promise.all([
    getNormalizedCounter(),
    chrome.storage.local.get(API_KEY_STORAGE_KEY),
  ]);
  renderCounter(counter);
  if (storedKey[API_KEY_STORAGE_KEY]) {
    els.apiKey.value = storedKey[API_KEY_STORAGE_KEY];
  }
})();
