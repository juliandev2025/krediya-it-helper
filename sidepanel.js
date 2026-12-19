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
  authGate: document.getElementById("auth-gate"),
  appContent: document.getElementById("app-content"),
  btnLoginGoogle: document.getElementById("btn-login-google"),
  btnLogout: document.getElementById("btn-logout"),
  authError: document.getElementById("auth-error"),
  userMeta: document.getElementById("user-meta"),
  userName: document.getElementById("user-name"),
  userEmail: document.getElementById("user-email"),
  userRoleBadge: document.getElementById("user-role-badge"),
  btnQueryCase: document.getElementById("btn-query-case"),
  queryResultCard: document.getElementById("query-result-card"),
  queryResultTitle: document.getElementById("query-result-title"),
  queryResultMeta: document.getElementById("query-result-meta"),
  queryResultBody: document.getElementById("query-result-body"),
  btnFeedbackUp: document.getElementById("btn-feedback-up"),
  btnFeedbackDown: document.getElementById("btn-feedback-down"),
  queryFeedbackStatus: document.getElementById("query-feedback-status"),
  btnAdminModal: document.getElementById("btn-admin-modal"),
  adminCaseModal: document.getElementById("admin-case-modal"),
  adminCaseTitle: document.getElementById("admin-case-title"),
  adminCaseProcedure: document.getElementById("admin-case-procedure"),
  adminCaseStatus: document.getElementById("admin-case-status"),
  btnAdminSave: document.getElementById("btn-admin-save"),
  btnAdminCancel: document.getElementById("btn-admin-cancel"),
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

const REQUIREMENT_CONTEXT = {
  Desbloqueo: {
    synonyms: [
      "desbloqueo",
      "desbloquear equipo",
      "quitar bloqueo",
      "activar equipo ya pagado",
      "pin de bloqueo",
      "clave personal",
    ],
    exclusions: "NO usar si el motivo es robo, hurto o extravío.",
  },
  "Cambio De Numero": {
    synonyms: [
      "cambio de número",
      "cambiar teléfono",
      "actualizar celular",
      "nueva línea",
      "cambió de sim",
      "nuevo whatsapp",
    ],
    exclusions: "NO usar si solo actualiza correo, dirección o nombre.",
  },
  "Calendario De Pagos": {
    synonyms: [
      "calendario de pagos",
      "plan de pagos",
      "fechas de pago",
      "próximo pago",
      "cronograma de cuotas",
    ],
    exclusions: "NO usar si pregunta saldo total o valor de cuota (Estado de cuenta).",
  },
  "Estado de cuenta": {
    synonyms: [
      "estado de cuenta",
      "cuánto debe",
      "saldo pendiente",
      "saldo actual",
      "cuotas pendientes",
      "fecha de corte",
    ],
    exclusions: "NO usar si envía comprobante para aplicar pago (Registro de pago) o pide liquidar todo (Pago total Anticipado).",
  },
  "Paz y salvo": {
    synonyms: ["paz y salvo", "certificado de paz y salvo", "carta de cancelación"],
    exclusions: "NO usar si apenas va a liquidar la deuda (Pago total Anticipado).",
  },
  "Pago total Anticipado": {
    synonyms: [
      "pago total anticipado",
      "liquidar todo",
      "cancelar totalidad",
      "total para cancelar",
      "liquidación total",
    ],
    exclusions: "NO usar si solo consulta saldo (Estado de cuenta).",
  },
  "Cambio de Imei y enrolamiento": {
    synonyms: [
      "enrolar",
      "reenrolar",
      "validar si está enrolado",
      "actualizar IMEI",
      "no enrolado",
      "cambio de IMEI",
    ],
    exclusions: "NO usar si pide liberar/desvincular/baja de equipo (Eliminación de Equipos) o si es laptop/portátil/PC.",
  },
  "Acuerdo de pago": {
    synonyms: ["acuerdo de pago", "convenio de pago", "refinanciación", "pactar cuotas"],
    exclusions: "NO usar si solo envía comprobante (Registro de pago).",
  },
  "Bloqueo por robo/perdida": {
    synonyms: ["robo", "hurto", "robaron", "pérdida", "extravío", "bloquear por robo"],
    exclusions: "NO usar si piden desbloquear/activar equipo (Desbloqueo).",
  },
  "Registro de pago": {
    synonyms: [
      "registro de pago",
      "registrar pago",
      "aplicar pago",
      "comprobante de pago",
      "soporte de pago",
      "voucher",
      "consignación",
      "pago no aplicado",
    ],
    exclusions: "NO usar si solo pregunta saldo (Estado de cuenta) o liquidación total (Pago total Anticipado).",
  },
  Formateos: {
    synonyms: ["formateo", "formatear", "hard reset", "reiniciar de fábrica"],
    exclusions: "NO usar si es liberación definitiva (Eliminación de Equipos).",
  },
  "Código OTP": {
    synonyms: ["código OTP", "OTP", "código de verificación", "no llega el código"],
    exclusions: "NO usar si es PIN de desbloqueo de pantalla (Desbloqueo).",
  },
  "Consulta Cambio Por Garantía": {
    synonyms: ["cambio por garantía", "garantía del equipo", "falla de fábrica"],
    exclusions: "NO usar si es devolución por retracto (Devoluciones).",
  },
  "Soporte de venta (Plataforma)": {
    synonyms: ["soporte de venta", "error en plataforma", "instancia de venta", "portal de ventas"],
    exclusions: "Separar de Venta Manual Claro si menciona Claro o carga manual.",
  },
  Recompra: {
    synonyms: ["recompra", "retanqueo", "segundo crédito", "renovar crédito"],
    exclusions: "NO usar si es estudio inicial de cupo (Revision de credito).",
  },
  "Cargue Éxito": {
    synonyms: ["cargue éxito", "carga éxito", "venta éxito", "almacenes éxito"],
    exclusions: "Solo para ventas/cargues de Éxito.",
  },
  "Soporte enrolamiento Laptop": {
    synonyms: ["enrolamiento laptop", "laptop", "portátil", "computador", "PC"],
    exclusions: "Usar siempre que mencione portátil/laptop/PC.",
  },
  "Revision de credito": {
    synonyms: ["revisión de crédito", "estudio de crédito", "validar cupo"],
    exclusions: "NO usar si es recompra.",
  },
  "Numero De Cliente y Contrato": {
    synonyms: ["número de cliente", "número de contrato", "consultar contrato"],
    exclusions: "NO usar si solo consulta saldo.",
  },
  "Soporte de ventas (Enrolamiento)": {
    synonyms: ["soporte de ventas enrolamiento", "QR de enrolamiento", "app de enrolamiento"],
    exclusions: "NO usar si es laptop/PC ni si pide liberar/quitar enrolamiento.",
  },
  "Prorroga Otorgada": {
    synonyms: ["prórroga otorgada", "prórroga aprobada", "prórroga autorizada", "prórroga concedida"],
    exclusions: "Exigir confirmación explícita; si solo solicita prórroga, devolver ''.",
  },
  "Prorroga Rechazada": {
    synonyms: ["prórroga rechazada", "prórroga negada", "prórroga denegada", "no procede prórroga"],
    exclusions: "Exigir confirmación explícita; si solo solicita prórroga, devolver ''.",
  },
  Devoluciones: {
    synonyms: ["devolución", "devoluciones", "retracto", "reversar venta"],
    exclusions: "NO usar si es garantía.",
  },
  "Eliminación de Equipos": {
    synonyms: ["liberación de equipo", "liberar equipo", "desvincular", "quitar enrolamiento", "baja de equipo"],
    exclusions: "Excluir si es solo enrolar, activar o cambiar IMEI.",
  },
  "Actualización de datos": {
    synonyms: ["actualización de datos", "actualizar correo", "cambiar email", "corregir nombre"],
    exclusions: "NO usar si es cambio de número celular.",
  },
  "Error Registro KrdYA": {
    synonyms: ["error registro KrdYA", "no deja registrar en KrdYA", "falla registro KrdYA"],
    exclusions: "NO usar para errores generales de plataforma sin KrdYA.",
  },
  "Venta Manual Claro": {
    synonyms: ["venta manual claro", "carga manual claro", "claro manual"],
    exclusions: "Separar explícitamente de Soporte de venta (Plataforma).",
  },
  "Apoyo PQR": {
    synonyms: ["PQR", "queja", "reclamo", "derecho de petición"],
    exclusions: "Solo quejas o reclamos formales.",
  },
};

function normalizeMatchText(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const NORMALIZED_REQUERIMIENTO_MAP = new Map(
  VALID_REQUERIMIENTOS.map((item) => [normalizeMatchText(item), item]),
);

function matchValidRequerimiento(rawValue) {
  const norm = normalizeMatchText(rawValue);
  if (!norm) return "";
  return NORMALIZED_REQUERIMIENTO_MAP.get(norm) || "";
}

function hasProrrogaResolution(text) {
  const norm = normalizeMatchText(text);
  if (!/\bprorroga\b/.test(norm)) return true;
  const approved = /(?:\botorg|\baprob|\baprueb|\bautoriz|\bconced)/.test(norm);
  const rejected =
    /(?:\brechaz|\bnegad|\bdenegad|\bno\s+procede|\bno\s+(?:se\s+|fue\s+)?(?:otorg|aprob|aprueb|autoriz|conced))/.test(
      norm,
    );
  return approved || rejected;
}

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

  const withoutImeis = text.replace(/\b\d{14,16}\b/g, " ");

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
  const t = normalizeMatchText(text);

  if (/\blaptop\b|\bportatil\b|\bcomputador|\bnotebook\b|\bpc\b/.test(t))
    return "Soporte enrolamiento Laptop";
  if (
    /(venta manual|carga manual).*\bclaro\b|\bclaro\b.*(venta manual|carga manual)|\bcargar venta claro\b/.test(
      t,
    )
  )
    return "Venta Manual Claro";
  if (/cargu?e\s*exito|almacenes?\s*exito/.test(t)) return "Cargue Éxito";
  if (/error.*registro.*krdya|krdya.*registro|no deja registrar.*krdya|error.*registro|no deja registrar/.test(t))
    return "Error Registro KrdYA";

  // Eliminación de Equipos vs Cambio de Imei y enrolamiento / Soporte de ventas (Enrolamiento)
  if (
    /(liberacion de equipo|liberar equipo|desvincular|quitar enrolamiento|baja de equipo)/.test(
      t,
    ) ||
    /(elimin|borr|quit).*(equipo|dispositivo|celular|enrol)/.test(t)
  ) {
    return "Eliminación de Equipos";
  }

  if (/devoluci|retracto|reversar venta/.test(t)) return "Devoluciones";

  // Reglas explícitas de prórroga; menciones genéricas ("para una prórroga")
  // quedan en "" para evitar inflar métricas falsas en la lista cerrada.
  if (
    /\bprorroga\b/.test(t) &&
    /(?:\brechaz|\bnegad|\bdenegad|\bno\s+procede|\bno\s+(?:se\s+|fue\s+)?(?:otorg|aprob|aprueb|autoriz|conced))/.test(
      t,
    )
  ) {
    return "Prorroga Rechazada";
  }
  if (
    /\bprorroga\b/.test(t) &&
    /(?:\botorg|\baprob|\baprueb|\bautoriz|\bconced)/.test(t)
  ) {
    return "Prorroga Otorgada";
  }
  if (/\bprorroga\b/.test(t)) {
    return "";
  }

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

  if (
    /(reenrol|validar si esta enrol|no enrolad|actualizar imei)/.test(t) ||
    (/imei/.test(t) && /(cambi|correg|modific|actualiz|errad|mal)/.test(t)) ||
    (/enrol/.test(t) && /imei/.test(t)) ||
    /imei/.test(t)
  ) {
    return "Cambio de Imei y enrolamiento";
  }
  if (/enrol/.test(t)) return "Soporte de ventas (Enrolamiento)";

  if (/robo|hurto|perdid|extravi|robaron/.test(t))
    return "Bloqueo por robo/perdida";
  if (/desbloque|activar equipo|bloquead|pin de bloqueo|clave personal/.test(t))
    return "Desbloqueo";
  if (/\botp\b|codigo de verificacion|no llega el codigo|\bcodigo\b/.test(t))
    return "Código OTP";
  if (/formate|hard reset|fabrica|reiniciar de fabrica/.test(t))
    return "Formateos";
  if (/garanti/.test(t)) return "Consulta Cambio Por Garantía";

  if (/paz y salvo/.test(t)) return "Paz y salvo";
  if (
    /pago\s*(total|anticipado)|liquidar tod|cancelar totalidad|total para cancelar|saldo para cancelar total/.test(
      t,
    )
  )
    return "Pago total Anticipado";
  if (/acuerdo de pago|convenio/.test(t)) return "Acuerdo de pago";
  if (
    /(registr|aplic|soporte|comprobante).*(pago|abono|cuota)|voucher|consignacion|pago fue aplicado|pago no aplicado/.test(
      t,
    )
  )
    return "Registro de pago";
  if (
    /estado de cuenta|cuanto debe|saldo pendiente|saldo restante|saldo actual|fecha de corte|valor (?:de la )?cuota|cuotas? (?:pagas|pagadas|pendientes)|cuantas cuotas/.test(
      t,
    )
  )
    return "Estado de cuenta";
  if (
    /calendario|plan de pago|fechas? de pago|cuando paga|proximo pago/.test(t)
  )
    return "Calendario De Pagos";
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

async function analyzeWithGemini(
  apiKey,
  chatTitle,
  selectedText,
  primaryText,
  contextText,
  quotedText = "",
  recentMessages = [],
  hasImageAttachment = false,
) {
  const endpoint =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

  const recentText = Array.isArray(recentMessages)
    ? recentMessages.filter(Boolean).slice(-4).join("\n---\n")
    : String(recentMessages || "");
  const combinedContext = [quotedText, contextText, recentText]
    .filter(Boolean)
    .join("\n---\n");
  const fullCaseText = [selectedText, primaryText, combinedContext]
    .filter(Boolean)
    .join("\n");

  const dictionaryText = VALID_REQUERIMIENTOS.map((cat) => {
    const info = REQUIREMENT_CONTEXT[cat] || { synonyms: [], exclusions: "" };
    return `- "${cat}": sinónimos/frases=[${info.synonyms.join(", ")}]. Exclusiones: ${info.exclusions}`;
  }).join("\n");

  const prompt = `Eres un clasificador experto de soporte IT para tiendas KrediYA en Colombia, Argentina y Ecuador.
Analiza el texto seleccionado, mensaje citado, mensaje principal y mensajes recientes del chat de WhatsApp para extraer los datos del caso.

REGLAS ESTRICTAS:
1. "cedula": Extrae el número de documento/cédula/DNI del cliente (6 a 11 dígitos, solo números, sin puntos ni espacios). NO confundas la cédula con un IMEI (15 dígitos) ni con un número de celular (ej. 10 dígitos que empiezan por 3 en Colombia o con prefijo +57). Prioriza "Texto seleccionado" y "Mensaje principal". Si solo seleccionaste un IMEI y no hay cédula en el caso, devuelve "".
2. "pais": Deduce entre "Colombia", "Argentina" o "Ecuador" según el grupo, prefijos telefónicos (+57 Colombia, +54 Argentina, +593 Ecuador) o jerga/tiendas (Claro, Éxito, WOM, Tigo -> Colombia; DNI -> Argentina).
3. "requerimiento": Elige EXACTAMENTE UNA opción de esta lista cerrada que mejor describa la gestión real del caso, o "" si no hay resolución/evidencia suficiente:
${JSON.stringify(["", ...VALID_REQUERIMIENTOS])}
4. "confidence": Número entre 0 y 1 indicando tu confianza en "requerimiento" (si no hay evidencia clara, usa < 0.65).
5. "evidenceSpan": Cita textual breve (máximo 140 caracteres) del mensaje que justifica el requerimiento elegido, o "" si no hay evidencia.
6. "needsManualReview": true si hay ambigüedad, falta evidencia suficiente, confidence < 0.65, o es una prórroga sin resolución explícita; false en caso contrario.
7. "reason": Explicación breve (1 frase) de por qué se eligió ese requerimiento o por qué requiere revisión manual.
8. REGLA ESTRICTA PARA PRÓRROGAS:
   - Solo asigna "Prorroga Otorgada" si hay evidencia explícita de aprobación, otorgamiento, autorización o concesión en el texto o hilo.
   - Solo asigna "Prorroga Rechazada" si hay evidencia explícita de rechazo, negación o denegación en el texto o hilo.
   - Si solo dice "para una prórroga" o solicita prórroga sin resolución explícita, devuelve "" en "requerimiento", needsManualReview=true y confidence < 0.65.

DICCIONARIO SEMÁNTICO Y DESAMBIGUACIÓN:
${dictionaryText}

Nombre del grupo: "${chatTitle}"
Adjunto visual (foto/QR/captura): ${hasImageAttachment ? (typeof hasImageAttachment === "string" ? hasImageAttachment : "Sí") : "No"}

Texto seleccionado por el asesor:
"""
${selectedText}
"""

Mensaje citado:
"""
${quotedText}
"""

Mensaje principal (prioridad alta):
"""
${primaryText}
"""

Mensajes recientes / contexto cercano:
"""
${combinedContext}
"""`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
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
              requerimiento: {
                type: "STRING",
                enum: ["", ...VALID_REQUERIMIENTOS],
              },
              confidence: { type: "NUMBER" },
              evidenceSpan: { type: "STRING" },
              needsManualReview: { type: "BOOLEAN" },
              reason: { type: "STRING" },
            },
            required: [
              "cedula",
              "pais",
              "requerimiento",
              "confidence",
              "evidenceSpan",
              "needsManualReview",
              "reason",
            ],
          },
        },
      }),
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const err = new Error(`API HTTP ${response.status}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  const parsed = JSON.parse(rawJson || "{}");
  const confidence =
    typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence)
      ? Math.max(0, Math.min(1, parsed.confidence))
      : 0;
  let requerimiento = matchValidRequerimiento(parsed.requerimiento);
  const evidenceSpan =
    typeof parsed.evidenceSpan === "string" ? parsed.evidenceSpan.trim() : "";
  const reason = typeof parsed.reason === "string" ? parsed.reason.trim() : "";
  const prorrogaSinResolucion =
    /\bprorroga\b/.test(normalizeMatchText(fullCaseText)) &&
    !hasProrrogaResolution(fullCaseText);
  let needsManualReview = Boolean(parsed.needsManualReview);
  if (
    !requerimiento ||
    confidence < 0.65 ||
    prorrogaSinResolucion ||
    ((requerimiento === "Prorroga Otorgada" ||
      requerimiento === "Prorroga Rechazada") &&
      !hasProrrogaResolution(fullCaseText)) ||
    needsManualReview
  ) {
    requerimiento = "";
    needsManualReview = true;
  }

  return {
    cedula: typeof parsed.cedula === "string" ? parsed.cedula.trim() : "",
    pais: ["Colombia", "Argentina", "Ecuador"].includes(parsed.pais)
      ? parsed.pais
      : "",
    requerimiento,
    confidence,
    evidenceSpan,
    needsManualReview,
    reason,
    source: "ai",
  };
}

async function classifyWithAI({
  chatTitle = "",
  selectedText = "",
  primaryText = "",
  contextText = "",
  quotedText = "",
  recentMessages = [],
  hasImageAttachment = false,
}) {
  const cleanPayload = {
    chatTitle: String(chatTitle ?? "").trim(),
    selectedText: String(selectedText ?? "").trim(),
    primaryText: String(primaryText ?? "").trim(),
    contextText: String(contextText ?? "").trim(),
    quotedText: String(quotedText ?? "").trim(),
    recentMessages: Array.isArray(recentMessages)
      ? recentMessages.map((m) => String(m ?? "").trim()).filter(Boolean).slice(-4)
      : [],
    hasImageAttachment:
      typeof hasImageAttachment === "boolean"
        ? hasImageAttachment
        : typeof hasImageAttachment === "string"
          ? hasImageAttachment.trim()
          : Boolean(hasImageAttachment),
  };

  let backendErr = null;
  try {
    return await sendBackendMessage("CLASSIFY_WHATSAPP_CASE", cleanPayload);
  } catch (err) {
    backendErr = err;
  }

  const apiKey = els.apiKey?.value?.trim();
  if (apiKey) {
    return await analyzeWithGemini(
      apiKey,
      cleanPayload.chatTitle,
      cleanPayload.selectedText,
      cleanPayload.primaryText,
      cleanPayload.contextText,
      cleanPayload.quotedText,
      cleanPayload.recentMessages,
      cleanPayload.hasImageAttachment,
    );
  }

  throw backendErr || new Error("IA no disponible");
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

  const selectedText = (res.selectedText || "").trim();
  const quotedText = (res.quotedText || "").trim();
  const recentMessages = Array.isArray(res.recentMessages)
    ? res.recentMessages.map((m) => String(m || "").trim()).filter(Boolean)
    : [];
  const primary = (selectedText || res.primaryText || "").trim();
  const context = (res.contextText || "").trim();
  const fullContext = [primary, quotedText, context, ...recentMessages]
    .filter(Boolean)
    .join("\n")
    .trim();
  const isUserSelection = res.source === "seleccion_usuario" || Boolean(selectedText);
  const localExtracted = res.extracted || {};

  if (!fullContext.trim()) {
    setStatus("Abre un chat o selecciona el mensaje del caso.");
    return false;
  }

  if (els.requerimiento) els.requerimiento.value = "";

  const tienda = detectTienda(res.chatTitle);
  if (tienda && els.tienda) els.tienda.value = tienda;

  const imeiMatch =
    localExtracted.imei ||
    (primary.match(/(?:^|\D)(\d{14,16})(?:\D|$)/) || [])[1] ||
    (fullContext.match(/(?:^|\D)(\d{14,16})(?:\D|$)/) || [])[1] ||
    "";
  if (els.imei) els.imei.value = imeiMatch;

  let backendFailInfo = "";
  const hasImageAttachment = Boolean(res.hasImageAttachment);
  try {
    setStatus("Clasificando caso con IA...");
    const aiResult = await classifyWithAI({
      chatTitle: res.chatTitle || "",
      selectedText,
      primaryText: primary,
      contextText: context,
      quotedText,
      recentMessages: recentMessages.slice(-4),
      hasImageAttachment,
    });

    const finalCedula =
      aiResult.cedula ||
      (isUserSelection ? localExtracted.cedula : "") ||
      extractCedula(primary) ||
      "";
    if (els.cedula) els.cedula.value = finalCedula;

    const finalPais = aiResult.pais || detectPais(res.chatTitle, fullContext);
    if (finalPais && els.pais) els.pais.value = finalPais;

    const matchedReq = matchValidRequerimiento(aiResult.requerimiento);
    const finalReq = aiResult.needsManualReview ? "" : matchedReq;
    if (els.requerimiento) {
      els.requerimiento.value = finalReq;
    }

    const imeiNote = localExtracted.imei
      ? ` | IMEI: ${localExtracted.imei}`
      : "";
    const evidenceNote = aiResult.evidenceSpan
      ? ` | Evidencia: "${aiResult.evidenceSpan}"`
      : "";
    const prorrogaPendiente =
      !finalReq && /\bprorroga\b/.test(normalizeMatchText(fullContext));
    if (prorrogaPendiente) {
      setStatus(
        `IA: Revisión manual — prórroga sin resolución (elige Otorgada o Rechazada)${evidenceNote}.`,
      );
    } else if (aiResult.needsManualReview || !finalReq) {
      setStatus(
        `IA: Revisión manual (${res.chatTitle || "chat"})${imeiNote}${evidenceNote}.`,
      );
    } else {
      setStatus(`IA (${res.chatTitle || "chat"})${imeiNote}${evidenceNote}.`);
    }
    return true;
  } catch (aiErr) {
    console.warn("Fallo IA, usando detector local:", aiErr);
    backendFailInfo = aiErr?.status
      ? `HTTP ${aiErr.status}`
      : aiErr?.message || "sin respuesta";
  }

  const cedula =
    localExtracted.cedula ||
    extractCedula(primary) ||
    (isUserSelection ? "" : extractCedula(context));
  const pais = detectPais(res.chatTitle, fullContext);
  const req = matchValidRequerimiento(
    (selectedText ? detectRequerimiento(selectedText) : "") ||
      (quotedText ? detectRequerimiento(quotedText) : "") ||
      detectRequerimiento(primary) ||
      localExtracted.requerimientoHint ||
      (isUserSelection ? "" : detectRequerimiento(fullContext)),
  );

  if (els.cedula) els.cedula.value = cedula;
  if (pais && els.pais) els.pais.value = pais;
  if (els.requerimiento) els.requerimiento.value = req || "";

  const origen = isUserSelection
    ? "selección del asesor"
    : res.source === "hilo_contextual"
      ? "hilo del caso"
      : "últimos mensajes";
  const imeiNote = localExtracted.imei ? ` | IMEI: ${localExtracted.imei}` : "";
  const prorrogaPendiente =
    !req && /\bprorroga\b/.test(normalizeMatchText(fullContext));
  const fallbackEvidence =
    selectedText || quotedText || primary || "";
  const fallbackEvidenceNote = fallbackEvidence
    ? ` | Evidencia: "${fallbackEvidence.slice(0, 80)}"`
    : "";
  if (prorrogaPendiente) {
    setStatus(
      `Fallback (${backendFailInfo}): Revisión manual — prórroga sin resolución${fallbackEvidenceNote}.`,
    );
  } else if (!req) {
    setStatus(
      `Fallback (${backendFailInfo}): Revisión manual desde ${origen} (${res.chatTitle || "chat"})${imeiNote}${fallbackEvidenceNote}.`,
    );
  } else {
    setStatus(
      `Fallback (${backendFailInfo}) desde ${origen} (${res.chatTitle || "chat"})${imeiNote}${fallbackEvidenceNote}.`,
    );
  }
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
let lastQueryResult = null;

function resetQueryResult() {
  lastQueryResult = null;
  if (els.queryResultCard) els.queryResultCard.hidden = true;
  if (els.queryResultTitle) els.queryResultTitle.textContent = "";
  if (els.queryResultMeta) els.queryResultMeta.textContent = "";
  if (els.queryResultBody) els.queryResultBody.textContent = "";
  if (els.queryFeedbackStatus) els.queryFeedbackStatus.textContent = "";
  if (els.btnFeedbackUp) els.btnFeedbackUp.disabled = false;
  if (els.btnFeedbackDown) els.btnFeedbackDown.disabled = false;
}

function setErrorCapture(dataUrl, label = "Listo (Ctrl+V para reemplazar)") {
  currentErrorCaptureWebP = dataUrl;
  resetQueryResult();
  if (els.errorCaptureImg) els.errorCaptureImg.src = dataUrl;
  if (els.errorCaptureInfo) els.errorCaptureInfo.textContent = label;
  els.errorCapturePreview?.classList.add("visible");
}

function clearErrorCapture() {
  currentErrorCaptureWebP = null;
  resetQueryResult();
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

// --- Autenticación y vista condicional según rol ---
function showAuthError(message) {
  if (!els.authError) return;
  els.authError.textContent = message || "";
  els.authError.hidden = !message;
}

function renderAuthState(user) {
  const isLoggedIn = Boolean(user && user.email);
  if (els.authGate) els.authGate.hidden = isLoggedIn;
  if (els.appContent) els.appContent.hidden = !isLoggedIn;
  if (els.userMeta) els.userMeta.hidden = !isLoggedIn;
  if (els.userEmail) {
    els.userEmail.hidden = !isLoggedIn;
    els.userEmail.textContent = user?.email || "";
  }
  if (els.userName) {
    els.userName.textContent = user?.name || user?.formLabel || "";
  }
  if (els.userRoleBadge) {
    els.userRoleBadge.textContent =
      user?.role === "Administrador" ? "Administrador" : "Asesor B2B";
  }
  if (els.adminSection) {
    els.adminSection.hidden = user?.role !== "Administrador";
  }
}

async function initAuthSession() {
  try {
    const user = await sendBackendMessage("AUTH_GET_SESSION");
    renderAuthState(user);
  } catch {
    renderAuthState(null);
  }
}

els.btnLoginGoogle?.addEventListener("click", async () => {
  showAuthError("");
  els.btnLoginGoogle.disabled = true;
  try {
    const user = await sendBackendMessage("AUTH_LOGIN");
    renderAuthState(user);
  } catch (err) {
    renderAuthState(null);
    showAuthError(err.message || "No se pudo iniciar sesión.");
  } finally {
    els.btnLoginGoogle.disabled = false;
  }
});

els.btnLogout?.addEventListener("click", async () => {
  try {
    await sendBackendMessage("AUTH_LOGOUT");
  } finally {
    showAuthError("");
    renderAuthState(null);
  }
});

initAuthSession();

// --- Conexión con backend vía background.js ---
function sendBackendMessage(type, payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, payload }, (res) => {
      if (chrome.runtime.lastError) {
        return reject(new Error(chrome.runtime.lastError.message));
      }
      if (!res?.ok) {
        const err = new Error(res?.error || "Error en comunicación con backend");
        if (res?.status) err.status = res.status;
        return reject(err);
      }
      resolve(res.data);
    });
  });
}

async function queryCase(image) {
  return sendBackendMessage("QUERY_CASE_BY_IMAGE", { image });
}

async function sendFeedback({
  logId = null,
  caseId = null,
  helpful,
  util,
  image = null,
  extractedJson = null,
  comentario = null,
  needsReview = false,
}) {
  const resolvedHelpful = typeof helpful === "boolean" ? helpful : util;
  return sendBackendMessage("SEND_CASE_FEEDBACK", {
    logId,
    caseId,
    helpful: resolvedHelpful,
    util: resolvedHelpful,
    image,
    extractedJson,
    comentario,
    needsReview,
  });
}

async function createCase({ titulo, procedimiento, image }) {
  return sendBackendMessage("CREATE_CASE", {
    titulo,
    procedimiento,
    image,
  });
}

const queryCaseByImage = queryCase;
const sendCaseFeedback = sendFeedback;
const createSupportCase = createCase;

function renderQueryResult(result) {
  lastQueryResult = result;
  if (!els.queryResultCard) return;

  els.queryResultCard.hidden = false;
  if (els.queryFeedbackStatus) els.queryFeedbackStatus.textContent = "";
  if (els.btnFeedbackUp) els.btnFeedbackUp.disabled = !result.match;
  if (els.btnFeedbackDown) els.btnFeedbackDown.disabled = false;

  if (result.match) {
    if (els.queryResultTitle) {
      els.queryResultTitle.textContent = result.titulo || "Caso encontrado";
    }
    if (els.queryResultMeta) {
      const pct = Math.round((result.confidence ?? 0.9) * 100);
      els.queryResultMeta.textContent = `${pct}%`;
    }
    if (els.queryResultBody) {
      els.queryResultBody.textContent = result.procedimiento || "";
    }
    if (els.btnFeedbackDown) {
      els.btnFeedbackDown.textContent = "👎 No sirvió";
    }
  } else {
    if (els.queryResultTitle) {
      els.queryResultTitle.textContent = "Sin coincidencia";
    }
    if (els.queryResultMeta) {
      els.queryResultMeta.textContent = result.reason || "SIN_COINCIDENCIA";
    }
    if (els.queryResultBody) {
      els.queryResultBody.textContent =
        "No se encontró un caso confirmado para esta captura. Puedes enviarla a revisión.";
    }
    if (els.btnFeedbackDown) {
      els.btnFeedbackDown.textContent = "👎 Solicitar revisión";
    }
  }
}

els.btnQueryCase?.addEventListener("click", async () => {
  if (!currentErrorCaptureWebP) {
    setStatus("Captura o pega una imagen primero.");
    return;
  }

  try {
    els.btnQueryCase.disabled = true;
    setStatus("Analizando captura con IA (3 etapas)...");
    const result = await queryCase(currentErrorCaptureWebP);
    renderQueryResult(result);
    setStatus(
      result.match
        ? `Solución encontrada: ${result.titulo}`
        : "Sin coincidencia confirmada.",
    );
  } catch (err) {
    setStatus(`Error al consultar: ${err.message}`);
  } finally {
    els.btnQueryCase.disabled = false;
  }
});

async function handleFeedbackClick(helpful) {
  if (!lastQueryResult) return;
  try {
    if (els.btnFeedbackUp) els.btnFeedbackUp.disabled = true;
    if (els.btnFeedbackDown) els.btnFeedbackDown.disabled = true;
    if (els.queryFeedbackStatus) {
      els.queryFeedbackStatus.textContent = "Enviando...";
    }

    const needsReview = !helpful;
    await sendFeedback({
      logId: lastQueryResult.logId ?? null,
      caseId: lastQueryResult.caseId ?? null,
      helpful,
      image: needsReview ? currentErrorCaptureWebP : null,
      extractedJson: lastQueryResult.extracted ?? null,
      needsReview,
    });

    if (els.queryFeedbackStatus) {
      els.queryFeedbackStatus.textContent = helpful
        ? "Gracias por confirmar."
        : "Enviado a revisión.";
    }
  } catch (err) {
    if (els.queryFeedbackStatus) {
      els.queryFeedbackStatus.textContent = `Error: ${err.message}`;
    }
    if (els.btnFeedbackUp) els.btnFeedbackUp.disabled = !lastQueryResult.match;
    if (els.btnFeedbackDown) els.btnFeedbackDown.disabled = false;
  }
}

els.btnFeedbackUp?.addEventListener("click", () => handleFeedbackClick(true));
els.btnFeedbackDown?.addEventListener("click", () =>
  handleFeedbackClick(false),
);

function closeAdminCaseModal() {
  els.adminCaseModal?.classList.remove("open");
  if (els.adminCaseStatus) els.adminCaseStatus.textContent = "";
}

els.btnAdminModal?.addEventListener("click", () => {
  if (!currentErrorCaptureWebP) {
    setStatus("Captura o pega primero la imagen de referencia del caso.");
    return;
  }
  if (els.adminCaseTitle) els.adminCaseTitle.value = "";
  if (els.adminCaseProcedure) els.adminCaseProcedure.value = "";
  if (els.adminCaseStatus) els.adminCaseStatus.textContent = "";
  els.adminCaseModal?.classList.add("open");
});

els.btnAdminCancel?.addEventListener("click", closeAdminCaseModal);

els.btnAdminSave?.addEventListener("click", async () => {
  const titulo = els.adminCaseTitle?.value.trim() || "";
  const procedimiento = els.adminCaseProcedure?.value.trim() || "";

  if (!titulo || !procedimiento || !currentErrorCaptureWebP) {
    if (els.adminCaseStatus) {
      els.adminCaseStatus.textContent =
        "Título, procedimiento y captura WebP son obligatorios.";
    }
    return;
  }

  try {
    els.btnAdminSave.disabled = true;
    if (els.adminCaseStatus) {
      els.adminCaseStatus.textContent =
        "Subiendo imagen e indexando caso en Supabase...";
    }
    const created = await createCase({
      titulo,
      procedimiento,
      image: currentErrorCaptureWebP,
    });
    closeAdminCaseModal();
    setStatus(`Caso indexado (#${created?.caso?.id || "ok"}): ${titulo}`);
  } catch (err) {
    if (els.adminCaseStatus) {
      els.adminCaseStatus.textContent = `Error: ${err.message}`;
    }
  } finally {
    els.btnAdminSave.disabled = false;
  }
});
