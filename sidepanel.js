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
  status: document.getElementById("status"),
  apiKey: document.getElementById("api-key"),
};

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

    setStatus("Cargando en formulario...");
    const opened = await openFormTab(getCurrentPayload());
    if (opened) {
      setStatus("Cargado de inmediato en tu pestaña del formulario.");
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
    const opened = await openFormTab(getCurrentPayload());
    if (opened) {
      setStatus("Cargado en tu pestaña del formulario. Revisa y envía.");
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
