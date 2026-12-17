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
  btnCapturarError: document.getElementById("btn-capturar-error"),
  errorCapturePreview: document.getElementById("error-capture-preview"),
  errorCaptureImg: document.getElementById("error-capture-img"),
  errorCaptureInfo: document.getElementById("error-capture-info"),
  btnClearCapture: document.getElementById("btn-clear-capture"),
  cropperModal: document.getElementById("cropper-modal"),
  cropperCanvas: document.getElementById("cropper-canvas"),
  btnCropConfirm: document.getElementById("btn-crop-confirm"),
  btnCropCancel: document.getElementById("btn-crop-cancel"),
  adminSection: document.getElementById("admin-section"),
};

const COUNTER_STORAGE_KEY = "krediya_case_counter";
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

  // Evita sumar dos veces el mismo caso si se pulsa por accidente en menos de 10 segundos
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
  if (els.btnExtraer) els.btnExtraer.disabled = busy;
  if (els.btnInmediato) els.btnInmediato.disabled = busy;
  if (els.btnCargar) els.btnCargar.disabled = busy;
}

function normalizeText(str) {
  return (str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

getNormalizedCounter().then(renderCounter);

chrome.storage.local.get(
  ["pais_default", "tiempo_default", "gemini_api_key"],
  (data) => {
    if (data.pais_default && els.pais) els.pais.value = data.pais_default;
    if (data.tiempo_default && els.tiempo)
      els.tiempo.value = data.tiempo_default;
    if (data.gemini_api_key && els.apiKey)
      els.apiKey.value = data.gemini_api_key;
  },
);

els.pais?.addEventListener("change", () => {
  chrome.storage.local.set({ pais_default: els.pais.value });
});

els.tiempo?.addEventListener("change", () => {
  chrome.storage.local.set({ tiempo_default: els.tiempo.value });
});

els.apiKey?.addEventListener("change", () => {
  chrome.storage.local.set({ gemini_api_key: els.apiKey.value.trim() });
  setStatus("API Key guardada localmente.");
});

els.btnResetHoy?.addEventListener("click", async () => {
  const current = await getNormalizedCounter();
  const updated = { date: getLocalDateKey(), today: 0, total: current.total };
  await chrome.storage.local.set({ [COUNTER_STORAGE_KEY]: updated });
  renderCounter(updated);
  setStatus("Contador de hoy reiniciado.");
});

els.btnResetTotal?.addEventListener("click", async () => {
  const updated = { date: getLocalDateKey(), today: 0, total: 0 };
  await chrome.storage.local.set({ [COUNTER_STORAGE_KEY]: updated });
  renderCounter(updated);
  setStatus("Contadores reiniciados a 0.");
});

function extractCedula(text) {
  if (!text) return "";

  const withoutImeis = text.replace(/\b\d{15}\b/g, " ");

  const explicitMatch = withoutImeis.match(
    /(?:c\.?c\.?|c[eé]dula|dni|documento|doc)[\s.:#-]*(\d{6,11})\b/i,
  );
  if (explicitMatch) return explicitMatch[1];

  if (/\bimei\b/i.test(text)) return "";

  const candidates = [...withoutImeis.matchAll(/\b(\d{6,11})\b/g)].map(
    (m) => m[1],
  );
  const nonPhone = candidates.find(
    (num) => !(num.length === 10 && num.startsWith("3")),
  );
  return nonPhone || "";
}

function detectPais(chatTitle, text) {
  const combined = normalizeText(`${chatTitle} ${text}`);
  if (/\b(argentina|arg|dni|caba)\b/.test(combined)) return "Argentina";
  if (/\b(ecuador|ecu|quito|guayaquil)\b/.test(combined)) return "Ecuador";
  if (/\b(colombia|col|bogota|claro|wom|exito|tigo)\b/.test(combined))
    return "Colombia";
  return "";
}

function detectTienda(chatTitle) {
  return (chatTitle || "").trim();
}

function detectRequerimiento(text) {
  if (!text) return "";
  const t = normalizeText(text);

  if (/\blaptop\b|\bportatil\b|\bcomputador/.test(t))
    return "Soporte enrolamiento Laptop";
  if (/venta manual.*claro|claro.*venta manual/.test(t))
    return "Venta Manual Claro";
  if (/cargue\s*exito/.test(t)) return "Cargue Éxito";
  if (/error.*registro|no deja registrar/.test(t))
    return "Error Registro KrdYA";
  if (/(elimin|borr|quit).*(equipo|dispositivo|celular)/.test(t))
    return "Eliminación de Equipos";
  if (/devoluci|retracto/.test(t)) return "Devoluciones";
  if (/prorroga.*(otorg|aprob)/.test(t)) return "Prorroga Otorgada";
  if (/prorroga.*(rechaz|negad)/.test(t)) return "Prorroga Rechazada";

  if (
    /(cambi|actualiz|modific|nuev).*(numer|linea|cel|telef|whatsapp|sim)/.test(
      t,
    ) ||
    /(numer|linea|cel|telef).*(nuev|no lo esta usando|perdi)/.test(t)
  ) {
    return "Cambio De Numero";
  }

  if (/(actualiz|correg|modific).*(dato|correo|email|nombre|direcci)/.test(t)) {
    return "Actualización de datos";
  }

  if (/imei/.test(t) && /(cambi|correg|modific|errad|mal)/.test(t))
    return "Cambio de Imei y enrolamiento";
  if (/enrol/.test(t) && /imei/.test(t)) return "Cambio de Imei y enrolamiento";
  if (/enrol/.test(t)) return "Soporte de ventas (Enrolamiento)";
  if (/imei/.test(t)) return "Cambio de Imei y enrolamiento";

  if (/robo|hurto|perdid|extravi|robaron/.test(t))
    return "Bloqueo por robo/perdida";
  if (/desbloque|bloquead|pin de bloqueo|clave personal/.test(t))
    return "Desbloqueo";
  if (/\botp\b|codigo de verificacion|no llega el codigo|\bcodigo\b/.test(t))
    return "Código OTP";
  if (/formate|hard reset|fabrica|reiniciar de fabrica/.test(t))
    return "Formateos";
  if (/garanti/.test(t)) return "Consulta Cambio Por Garantía";

  if (/paz y salvo/.test(t)) return "Paz y salvo";
  if (/pago.*(total|anticip)|liquidar total|cancelar totalidad/.test(t))
    return "Pago total Anticipado";
  if (/acuerdo de pago|convenio/.test(t)) return "Acuerdo de pago";
  if (/calendario|plan de pago|fechas de pago/.test(t))
    return "Calendario De Pagos";
  if (/estado de cuenta|cuanto debe|saldo pendiente/.test(t))
    return "Estado de cuenta";
  if (
    /(registr|aplic|soporte|comprobante).*(pago|abono|cuota)|pago fue aplicado/.test(
      t,
    )
  )
    return "Registro de pago";
  if (/contrato|numero de cliente/.test(t))
    return "Numero De Cliente y Contrato";
  if (/revision.*credito|estudio.*credito|cupo/.test(t))
    return "Revision de credito";
  if (/recompra|retanqueo|segundo credito/.test(t)) return "Recompra";
  if (/\bpqr\b|queja|reclamo|derecho de peticion/.test(t)) return "Apoyo PQR";
  if (/plataforma|instancia|venta/.test(t))
    return "Soporte de venta (Plataforma)";

  return "";
}

async function analyzeWithGemini(apiKey, chatTitle, primaryText, contextText) {
  const endpoint =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";

  const prompt = `Eres un clasificador experto de soporte IT para tiendas KrediYA en Colombia, Argentina y Ecuador.
Analiza el mensaje principal seleccionado y el contexto del chat de WhatsApp para extraer los datos del caso.

REGLAS ESTRICTAS:
1. "cedula": Extrae el número de documento/cédula/DNI del cliente (6 a 11 dígitos, solo números, sin puntos ni espacios). NO confundas la cédula con un IMEI (15 dígitos) ni con un número de celular (ej. 10 dígitos que empiezan por 3 en Colombia o con prefijo +57). Prioriza el "Mensaje seleccionado". Si solo seleccionaste un IMEI y no hay cédula en el caso, devuelve "".
2. "pais": Deduce entre "Colombia", "Argentina" o "Ecuador" según el grupo, prefijos telefónicos (+57 Colombia, +54 Argentina, +593 Ecuador) o jerga/tiendas (Claro, Éxito, WOM, Tigo -> Colombia; DNI -> Argentina).
3. "requerimiento": Elige EXACTAMENTE UNA opción de esta lista cerrada que mejor describa la gestión real del caso:
${JSON.stringify(VALID_REQUERIMIENTOS)}

Nombre del grupo: "${chatTitle}"

Mensaje seleccionado (prioridad alta):
"""
${primaryText}
"""

Contexto cercano en el hilo:
"""
${contextText}
"""`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            cedula: { type: "STRING" },
            pais: {
              type: "STRING",
              enum: ["Colombia", "Argentina", "Ecuador"],
            },
            requerimiento: { type: "STRING", enum: VALID_REQUERIMIENTOS },
          },
          required: ["cedula", "pais", "requerimiento"],
        },
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`API HTTP ${response.status}`);
  }

  const data = await response.json();
  const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  return JSON.parse(rawJson);
}

async function readWhatsappDirect(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["whatsapp-content.js"],
  });

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      if (typeof window.extractKrediyaWhatsappContext === "function") {
        return window.extractKrediyaWhatsappContext();
      }
      return null;
    },
  });

  return results?.[0]?.result || null;
}

function getCurrentPayload() {
  return {
    pais: els.pais?.value || "",
    cedula: els.cedula?.value.trim() || "",
    requerimiento: els.requerimiento?.value || "",
    tiempo: els.tiempo?.value || "",
    tienda: els.tienda?.value.trim() || "",
  };
}

function openFormTab(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: "OPEN_PREFILLED_FORM", payload },
      (res) => {
        resolve(Boolean(res?.ok));
      },
    );
  });
}

async function captureFromWhatsapp() {
  setStatus("Leyendo WhatsApp Web...");
  const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
  if (!tabs.length) {
    setStatus("Abre WhatsApp Web primero.");
    return false;
  }

  const activeWaTab = tabs.find((t) => t.active) || tabs[0];
  const res = await readWhatsappDirect(activeWaTab.id);

  if (!res?.ok) {
    setStatus("No se pudo leer WhatsApp Web.");
    return false;
  }

  const primary = res.primaryText || "";
  const context = res.contextText || "";
  const fullContext = `${primary}\n${context}`;

  if (!fullContext.trim()) {
    setStatus("Abre un chat o selecciona el mensaje del caso.");
    return false;
  }

  const tienda = detectTienda(res.chatTitle);
  if (tienda && els.tienda) els.tienda.value = tienda;

  const apiKey = els.apiKey?.value?.trim();
  if (apiKey) {
    try {
      setStatus("Analizando caso con Gemini...");
      const aiResult = await analyzeWithGemini(
        apiKey,
        res.chatTitle,
        primary,
        context,
      );

      if (els.cedula) els.cedula.value = aiResult.cedula || "";
      if (aiResult.pais && els.pais) els.pais.value = aiResult.pais;
      if (
        aiResult.requerimiento &&
        VALID_REQUERIMIENTOS.includes(aiResult.requerimiento) &&
        els.requerimiento
      ) {
        els.requerimiento.value = aiResult.requerimiento;
      }

      setStatus(`IA completó el caso (${res.chatTitle || "chat"}).`);
      return true;
    } catch (aiErr) {
      console.warn("Fallo IA, usando detector local:", aiErr);
    }
  }

  const cedula = extractCedula(primary) || extractCedula(context);
  const pais = detectPais(res.chatTitle, fullContext);
  const req = detectRequerimiento(primary) || detectRequerimiento(fullContext);

  if (els.cedula) els.cedula.value = cedula;
  if (pais && els.pais) els.pais.value = pais;
  if (req && els.requerimiento) els.requerimiento.value = req;

  const origen =
    res.source === "hilo_contextual" ? "hilo del caso" : "últimos mensajes";
  setStatus(`Capturado desde ${origen} (${res.chatTitle || "chat"}).`);
  return true;
}

els.btnExtraer?.addEventListener("click", async () => {
  try {
    setBusy(true);
    await captureFromWhatsapp();
  } catch (err) {
    setStatus(`Error: ${err.message}`);
  } finally {
    setBusy(false);
  }
});

els.btnInmediato?.addEventListener("click", async () => {
  try {
    setBusy(true);
    const ok = await captureFromWhatsapp();
    if (!ok) return;

    const payload = getCurrentPayload();
    setStatus("Cargando en formulario...");
    const opened = await openFormTab(payload);
    if (opened) {
      const stats = await incrementCounter(payload);
      setStatus(`Cargado (Hoy: ${stats.today} | Total: ${stats.total}).`);
    } else {
      setStatus("No se pudo cargar la pestaña del formulario.");
    }
  } catch (err) {
    setStatus(`Error: ${err.message}`);
  } finally {
    setBusy(false);
  }
});

els.btnCargar?.addEventListener("click", async () => {
  try {
    setBusy(true);
    const payload = getCurrentPayload();
    const opened = await openFormTab(payload);
    if (opened) {
      const stats = await incrementCounter(payload);
      setStatus(
        `Cargado (Hoy: ${stats.today} | Total: ${stats.total}). Revisa y envía.`,
      );
    } else {
      setStatus("No se pudo cargar la pestaña del formulario.");
    }
  } finally {
    setBusy(false);
  }
});

els.btnLimpiar?.addEventListener("click", () => {
  if (els.cedula) els.cedula.value = "";
  if (els.requerimiento) els.requerimiento.value = "";
  if (els.tienda) els.tienda.value = "";
  setStatus("Campos limpiados.");
});

// --- Captura de error, recorte con Canvas nativo y pegado Ctrl+V ---
const MAX_CAPTURE_WIDTH = 1280;
const WEBP_QUALITY = 0.85;
let currentErrorCaptureWebP = null;

function setErrorCapture(dataUrl, label = "Listo (Ctrl+V para reemplazar)") {
  currentErrorCaptureWebP = dataUrl;
  if (els.errorCaptureImg) els.errorCaptureImg.src = dataUrl;
  if (els.errorCaptureInfo) els.errorCaptureInfo.textContent = label;
  els.errorCapturePreview?.classList.add("visible");
}

function clearErrorCapture() {
  currentErrorCaptureWebP = null;
  if (els.errorCaptureImg) els.errorCaptureImg.removeAttribute("src");
  els.errorCapturePreview?.classList.remove("visible");
}

els.btnClearCapture?.addEventListener("click", clearErrorCapture);

function compressRegionToWebP(img, sx, sy, sw, sh) {
  const scale = sw > MAX_CAPTURE_WIDTH ? MAX_CAPTURE_WIDTH / sw : 1;
  const outW = Math.max(1, Math.round(sw * scale));
  const outH = Math.max(1, Math.round(sh * scale));

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext("2d");
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  return outCanvas.toDataURL("image/webp", WEBP_QUALITY);
}

function loadImageFromBlobOrUrl(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo cargar la imagen."));
    img.src = src;
  });
}

document.addEventListener("paste", async (event) => {
  const items = event.clipboardData?.items;
  if (!items) return;

  for (const item of items) {
    if (item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (!file) continue;
      try {
        const objectUrl = URL.createObjectURL(file);
        const img = await loadImageFromBlobOrUrl(objectUrl);
        URL.revokeObjectURL(objectUrl);
        const webpDataUrl = compressRegionToWebP(
          img,
          0,
          0,
          img.naturalWidth,
          img.naturalHeight,
        );
        setErrorCapture(webpDataUrl, "Pegado desde portapapeles (WebP)");
        setStatus("Captura pegada desde el portapapeles.");
      } catch (err) {
        setStatus(`Error al procesar imagen pegada: ${err.message}`);
      }
      break;
    }
  }
});

let cropState = null;

function drawCropper() {
  if (!cropState || !els.cropperCanvas) return;
  const { img, sel } = cropState;
  const canvas = els.cropperCanvas;
  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  if (sel && sel.w > 2 && sel.h > 2) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      img,
      (sel.x / canvas.width) * img.naturalWidth,
      (sel.y / canvas.height) * img.naturalHeight,
      (sel.w / canvas.width) * img.naturalWidth,
      (sel.h / canvas.height) * img.naturalHeight,
      sel.x,
      sel.y,
      sel.w,
      sel.h,
    );
    ctx.strokeStyle = "#f5b400";
    ctx.lineWidth = 2;
    ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
  }
}

function openCropperModal(img) {
  const canvas = els.cropperCanvas;
  if (!canvas) return;

  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  cropState = {
    img,
    dragging: false,
    startX: 0,
    startY: 0,
    sel: null,
  };
  drawCropper();
  els.cropperModal?.classList.add("open");
}

function closeCropperModal() {
  els.cropperModal?.classList.remove("open");
  cropState = null;
}

function getCanvasPoint(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / rect.width) * canvas.width,
    y: ((clientY - rect.top) / rect.height) * canvas.height,
  };
}

els.cropperCanvas?.addEventListener("mousedown", (e) => {
  if (!cropState) return;
  const pt = getCanvasPoint(els.cropperCanvas, e.clientX, e.clientY);
  cropState.dragging = true;
  cropState.startX = pt.x;
  cropState.startY = pt.y;
  cropState.sel = { x: pt.x, y: pt.y, w: 0, h: 0 };
});

els.cropperCanvas?.addEventListener("mousemove", (e) => {
  if (!cropState?.dragging) return;
  const pt = getCanvasPoint(els.cropperCanvas, e.clientX, e.clientY);
  cropState.sel = {
    x: Math.min(cropState.startX, pt.x),
    y: Math.min(cropState.startY, pt.y),
    w: Math.abs(pt.x - cropState.startX),
    h: Math.abs(pt.y - cropState.startY),
  };
  drawCropper();
});

window.addEventListener("mouseup", () => {
  if (cropState?.dragging) {
    cropState.dragging = false;
  }
});

els.btnCropCancel?.addEventListener("click", closeCropperModal);

els.btnCropConfirm?.addEventListener("click", () => {
  if (!cropState) return;
  const { img, sel } = cropState;
  const useFull = !sel || sel.w < 10 || sel.h < 10;
  const sx = useFull ? 0 : Math.round(sel.x);
  const sy = useFull ? 0 : Math.round(sel.y);
  const sw = useFull ? img.naturalWidth : Math.round(sel.w);
  const sh = useFull ? img.naturalHeight : Math.round(sel.h);

  const webpDataUrl = compressRegionToWebP(img, sx, sy, sw, sh);
  setErrorCapture(webpDataUrl, "Recorte de pantalla (WebP)");
  setStatus("Recorte listo para enviar.");
  closeCropperModal();
});

els.btnCapturarError?.addEventListener("click", async () => {
  try {
    setBusy(true);
    setStatus("Capturando pestaña activa...");
    const dataUrl = await chrome.tabs.captureVisibleTab(null, {
      format: "png",
    });
    const img = await loadImageFromBlobOrUrl(dataUrl);
    openCropperModal(img);
    setStatus("Encuadra el área del error y confirma el recorte.");
  } catch (err) {
    setStatus(`Error de captura: ${err.message}`);
  } finally {
    setBusy(false);
  }
});

// --- Vista condicional según rol ---
function renderAdminView(user) {
  if (!els.adminSection) return;
  els.adminSection.hidden = user?.role !== "Administrador";
}

chrome.storage.local
  .get("krediya_user")
  .then((res) => renderAdminView(res.krediya_user))
  .catch(() => renderAdminView(null));
