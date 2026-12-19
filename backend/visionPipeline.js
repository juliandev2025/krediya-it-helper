import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const EXTRACTION_MODEL =
  process.env.GEMINI_EXTRACTION_MODEL || "gemini-2.5-flash";
const VERIFY_MODEL = process.env.GEMINI_VERIFY_MODEL || "gemini-2.5-flash";
const EMBEDDING_MODEL =
  process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";

const EXTRACTION_SYSTEM_INSTRUCTION =
  "Eres un extractor estructurado de capturas de soporte técnico B2B. Extrae únicamente lo observable en la imagen sin inventar ni completar datos faltantes.";

const VERIFY_SYSTEM_INSTRUCTION =
  "Eres un verificador visual estricto anti-alucinación para soporte técnico B2B. Compara la captura de consulta contra los candidatos Top 3. Confirma match=true ÚNICAMENTE si la captura corresponde exactamente al mismo error, código o pantalla funcional que uno de los candidatos, devolviendo su caseId, confidence (0..1), titulo y procedimiento exacto del candidato. Si ningún candidato coincide con certeza, devuelve match=false y reason='SIN_COINCIDENCIA' sin inventar instrucciones.";

export function parseImageDataUrl(dataUrl) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || "");
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return { mimeType: "image/webp", data: dataUrl || "" };
}

async function loadCandidateImagePart(supabase, storageBucket, candidate) {
  if (candidate.storage_path) {
    const { data, error } = await supabase.storage
      .from(storageBucket)
      .download(candidate.storage_path);
    if (!error && data) {
      const buffer = Buffer.from(await data.arrayBuffer());
      return {
        inlineData: {
          mimeType: data.type || "image/webp",
          data: buffer.toString("base64"),
        },
      };
    }
  }

  if (candidate.image_url?.startsWith("data:")) {
    const parsed = parseImageDataUrl(candidate.image_url);
    if (parsed.data) {
      return { inlineData: { mimeType: parsed.mimeType, data: parsed.data } };
    }
  }

  if (candidate.image_url?.startsWith("http")) {
    const resp = await fetch(candidate.image_url);
    if (resp.ok) {
      const buffer = Buffer.from(await resp.arrayBuffer());
      const mimeType = resp.headers.get("content-type") || "image/webp";
      return {
        inlineData: { mimeType, data: buffer.toString("base64") },
      };
    }
  }

  return null;
}

/**
 * Etapa 1: Extracción estructurada con Gemini 4 Hydrogen.
 */
export async function extractStructuredFromImage(imageDataUrl) {
  const { mimeType, data } = parseImageDataUrl(imageDataUrl);
  if (!data) {
    throw new Error("Imagen base64 vacía o inválida");
  }

  const response = await ai.models.generateContent({
    model: EXTRACTION_MODEL,
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType, data } },
          {
            text: "Extrae los códigos de error exactos, el texto literal visible en pantalla, el módulo o pantalla de la UI y un resumen visual breve.",
          },
        ],
      },
    ],
    config: {
      temperature: 0.1,
      systemInstruction: EXTRACTION_SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          codigosError: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          textoLiteral: { type: Type.STRING },
          moduloUI: { type: Type.STRING },
          resumenVisual: { type: Type.STRING },
        },
        required: ["codigosError", "textoLiteral", "moduloUI", "resumenVisual"],
      },
    },
  });

  return JSON.parse(response.text);
}

/**
 * Genera el vector de embedding de 768 dimensiones sobre moduloUI + textoLiteral + resumenVisual.
 */
export async function embedCaseMetadata({
  moduloUI = "",
  textoLiteral = "",
  resumenVisual = "",
}) {
  const text = `${moduloUI}\n${textoLiteral}\n${resumenVisual}`.trim();
  const response = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: text || "consulta de soporte tecnico",
    config: {
      outputDimensionality: 768,
    },
  });

  const values = response.embeddings?.[0]?.values || [];
  if (values.length !== 768) {
    throw new Error(`Dimensión de embedding inesperada: ${values.length}`);
  }
  return values;
}

/**
 * Etapa 2: Búsqueda Híbrida Top 3 (FTS + Vector coseno + RRF) vía RPC en Supabase.
 */
export async function searchHybridTop3(supabase, extracted, embedding) {
  const lexicalQuery = [
    ...(extracted.codigosError || []),
    extracted.moduloUI || "",
    extracted.textoLiteral || "",
  ]
    .join(" ")
    .trim();

  const vectorLiteral = `[${embedding.join(",")}]`;

  const { data, error } = await supabase.rpc("match_b2b_cases_hybrid", {
    query_text: lexicalQuery,
    query_embedding: vectorLiteral,
    match_count: 3,
    rrf_k: 60,
  });

  if (error) {
    throw new Error(`Error en búsqueda híbrida Supabase: ${error.message}`);
  }

  return (data || []).slice(0, 3);
}

/**
 * Etapa 3: Verificación visual anti-alucinación en una sola llamada multimodal con Gemini 4 Argon.
 */
export async function verifyVisualMatch(
  supabase,
  storageBucket,
  queryImageDataUrl,
  candidates,
) {
  if (!candidates || candidates.length === 0) {
    return { match: false, reason: "SIN_COINCIDENCIA" };
  }

  const top3 = candidates.slice(0, 3);
  const candidateImageParts = await Promise.all(
    top3.map((c) => loadCandidateImagePart(supabase, storageBucket, c)),
  );

  const parts = [];

  top3.forEach((c, idx) => {
    parts.push({
      text: `CANDIDATO caseId=${c.id} | titulo=${c.titulo} | moduloUI=${c.modulo_ui} | codigos=${(c.codigos_error || []).join(", ")} | textoLiteral=${c.texto_literal} | procedimiento=${c.procedimiento}`,
    });
    if (candidateImageParts[idx]) {
      parts.push(candidateImageParts[idx]);
    }
  });

  const queryImg = parseImageDataUrl(queryImageDataUrl);
  parts.push({ text: "CAPTURA_CONSULTA_ASESOR:" });
  parts.push({
    inlineData: { mimeType: queryImg.mimeType, data: queryImg.data },
  });

  const response = await ai.models.generateContent({
    model: VERIFY_MODEL,
    contents: [{ role: "user", parts }],
    config: {
      temperature: 0,
      systemInstruction: VERIFY_SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          match: { type: Type.BOOLEAN },
          caseId: { type: Type.INTEGER },
          confidence: { type: Type.NUMBER },
          titulo: { type: Type.STRING },
          procedimiento: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: ["match"],
      },
    },
  });

  const result = JSON.parse(response.text);
  if (!result.match) {
    return { match: false, reason: "SIN_COINCIDENCIA" };
  }

  const matched = top3.find((c) => Number(c.id) === Number(result.caseId));
  if (!matched) {
    return { match: false, reason: "SIN_COINCIDENCIA" };
  }

  return {
    match: true,
    caseId: Number(matched.id),
    confidence: result.confidence ?? 0.9,
    titulo: matched.titulo,
    procedimiento: matched.procedimiento,
  };
}

/**
 * Pipeline completo de 3 etapas para consulta visual.
 */
export async function runVisionQueryPipeline(
  supabase,
  storageBucket,
  imageDataUrl,
) {
  const extracted = await extractStructuredFromImage(imageDataUrl);
  const embedding = await embedCaseMetadata(extracted);
  const candidates = await searchHybridTop3(supabase, extracted, embedding);
  const verification = await verifyVisualMatch(
    supabase,
    storageBucket,
    imageDataUrl,
    candidates,
  );
  return { extracted, verification };
}

export const VALID_REQUERIMIENTOS = [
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

export const RICH_REQUIREMENT_TAXONOMY = {
  Desbloqueo: {
    label: "Desbloqueo",
    definition: "Solicitud para desbloquear un equipo ya pagado, al día o con bloqueo por mora resuelta/pin de desbloqueo.",
    positiveSignals: ["desbloquear equipo", "quitar bloqueo", "pin de bloqueo", "clave personal", "cliente al día pero sigue bloqueado", "activar equipo ya pagado"],
    aliases: ["desbloqueo", "unlock", "liberar bloqueo de pantalla"],
    negativeSignals: ["robo", "hurto", "extravío", "eliminar equipo", "cambio de imei", "re-enrolar"],
    requiresExplicitResolution: false,
    requiredEvidence: "Mención de equipo bloqueado que requiere desbloqueo/PIN tras pago o al día.",
    precedence: 70,
  },
  "Cambio De Numero": {
    label: "Cambio De Numero",
    definition: "Actualización del número de celular o línea telefónica registrada del cliente.",
    positiveSignals: ["cambio de número", "cambiar teléfono", "actualizar celular", "nueva línea", "cambió de sim", "nuevo whatsapp"],
    aliases: ["cambio de celular", "actualizar número"],
    negativeSignals: ["solo correo", "solo dirección", "solo nombre", "actualización de datos generales"],
    requiresExplicitResolution: false,
    precedence: 60,
  },
  "Calendario De Pagos": {
    label: "Calendario De Pagos",
    definition: "Consulta de fechas de pago, cronograma o plan de cuotas futuras.",
    positiveSignals: ["calendario de pagos", "plan de pagos", "fechas de pago", "próximo pago", "cronograma de cuotas"],
    aliases: ["fechas de cuota", "cuándo toca pagar"],
    negativeSignals: ["saldo total", "cuánto debe", "estado de cuenta", "liquidar todo"],
    requiresExplicitResolution: false,
    precedence: 55,
  },
  "Estado de cuenta": {
    label: "Estado de cuenta",
    definition: "Consulta de saldo pendiente, valor de cuota, cuotas restantes o estado financiero actual del crédito.",
    positiveSignals: ["estado de cuenta", "cuánto debe", "saldo pendiente", "saldo actual", "cuotas pendientes", "fecha de corte"],
    aliases: ["saldo", "detalle de deuda"],
    negativeSignals: ["comprobante de pago", "aplicar pago", "liquidar todo", "pago anticipado", "acuerdo de pago"],
    requiresExplicitResolution: false,
    precedence: 60,
  },
  "Paz y salvo": {
    label: "Paz y salvo",
    definition: "Solicitud de certificado o confirmación de paz y salvo tras finalizar el crédito.",
    positiveSignals: ["paz y salvo", "certificado de paz y salvo", "carta de no adeudo", "crédito finalizado"],
    aliases: ["certificado de cancelación"],
    negativeSignals: ["pago total anticipado", "saldo pendiente"],
    requiresExplicitResolution: false,
    precedence: 75,
  },
  "Pago total Anticipado": {
    label: "Pago total Anticipado",
    definition: "Solicitud para liquidar o cancelar el 100% del crédito de forma anticipada.",
    positiveSignals: ["pago total anticipado", "liquidar crédito", "cancelar todo el saldo", "pagar todo anticipado", "monto para liquidar"],
    aliases: ["liquidación total", "pago anticipado"],
    negativeSignals: ["comprobante de cuota", "registro de pago", "acuerdo de pago", "estado de cuenta"],
    requiresExplicitResolution: false,
    precedence: 75,
  },
  "Cambio de Imei y enrolamiento": {
    label: "Cambio de Imei y enrolamiento",
    definition: "Reemplazo de IMEI asociado al crédito y nuevo enrolamiento del dispositivo (por garantía, cambio de equipo o error de IMEI).",
    positiveSignals: ["cambio de imei", "nuevo imei", "enrolar nuevo equipo", "re-enrolar", "cambio de equipo por garantía"],
    aliases: ["cambio imei", "enrolamiento nuevo imei"],
    negativeSignals: ["eliminar equipo definitivamente", "desbloqueo de equipo actual", "solo soporte de venta"],
    requiresExplicitResolution: false,
    requiredEvidence: "Mención explícita de cambio de IMEI o re-enrolamiento de equipo.",
    precedence: 85,
  },
  "Acuerdo de pago": {
    label: "Acuerdo de pago",
    definition: "Negociación o solicitud de convenio/acuerdo para ponerse al día con cuotas vencidas.",
    positiveSignals: ["acuerdo de pago", "convenio de pago", "refinanciación", "plan para ponerse al día"],
    aliases: ["convenio", "arreglo de pago"],
    negativeSignals: ["comprobante de pago", "registro de pago", "estado de cuenta", "pago total anticipado"],
    requiresExplicitResolution: false,
    precedence: 70,
  },
  "Bloqueo por robo/perdida": {
    label: "Bloqueo por robo/perdida",
    definition: "Solicitud de bloqueo de equipo por hurto, robo o extravío.",
    positiveSignals: ["robo", "hurto", "robado", "perdida", "pérdida", "extraviado", "se perdió el celular"],
    aliases: ["bloqueo por hurto", "reporte de robo"],
    negativeSignals: ["desbloqueo", "equipo al día"],
    requiresExplicitResolution: false,
    precedence: 90,
  },
  "Registro de pago": {
    label: "Registro de pago",
    definition: "Envío de comprobante o soporte de pago para que sea aplicado/registrado en el sistema.",
    positiveSignals: ["registro de pago", "comprobante de pago", "soporte de pago", "ya pagué", "adjunto recibo", "aplicar pago"],
    aliases: ["aplicación de pago", "validar pago"],
    negativeSignals: ["estado de cuenta", "cuánto debe", "pago total anticipado", "acuerdo de pago"],
    requiresExplicitResolution: false,
    requiredEvidence: "Comprobante/soporte de pago o confirmación de pago realizado pendiente de registro.",
    precedence: 80,
  },
  Formateos: {
    label: "Formateos",
    definition: "Asistencia o autorización relacionada con formateo, restablecimiento de fábrica o borrado del equipo.",
    positiveSignals: ["formateo", "formatear", "restablecer de fábrica", "resetear equipo", "hard reset"],
    aliases: ["borrado de fábrica"],
    negativeSignals: ["eliminación de equipos", "cambio de imei"],
    requiresExplicitResolution: false,
    precedence: 70,
  },
  "Código OTP": {
    label: "Código OTP",
    definition: "Solicitud o reenvío de código OTP / verificación SMS para continuar un proceso.",
    positiveSignals: ["código otp", "otp", "código de verificación", "no llega el código", "token sms"],
    aliases: ["pin otp", "código sms"],
    negativeSignals: ["pin de bloqueo", "desbloqueo"],
    requiresExplicitResolution: false,
    precedence: 85,
  },
  "Consulta Cambio Por Garantía": {
    label: "Consulta Cambio Por Garantía",
    definition: "Consulta sobre el proceso o estado de cambio de equipo por garantía.",
    positiveSignals: ["cambio por garantía", "garantía del equipo", "equipo defectuoso", "falla de fábrica"],
    aliases: ["consulta garantía"],
    negativeSignals: ["cambio de imei y enrolamiento"],
    requiresExplicitResolution: false,
    precedence: 65,
  },
  "Soporte de venta (Plataforma)": {
    label: "Soporte de venta (Plataforma)",
    definition: "Incidencia técnica en la plataforma web/app durante el flujo de venta (errores de carga, botón, sesión, validación).",
    positiveSignals: ["soporte de venta", "error en plataforma", "no deja avanzar venta", "plataforma caída", "falla en el sistema"],
    aliases: ["falla plataforma venta"],
    negativeSignals: ["venta manual claro", "error registro krdya", "enrolamiento", "qr de enrolamiento"],
    requiresExplicitResolution: false,
    precedence: 65,
  },
  Recompra: {
    label: "Recompra",
    definition: "Consulta o gestión de recompra / nuevo crédito para cliente recurrente.",
    positiveSignals: ["recompra", "segundo crédito", "volver a sacar equipo", "cliente recurrente"],
    aliases: ["nuevo crédito recompra"],
    negativeSignals: ["revisión de crédito"],
    requiresExplicitResolution: false,
    precedence: 65,
  },
  "Cargue Éxito": {
    label: "Cargue Éxito",
    definition: "Gestión o incidencia de cargue de ventas/inventarios en tiendas Éxito.",
    positiveSignals: ["cargue éxito", "almacenes éxito", "cargue exito", "tienda éxito"],
    aliases: ["éxito"],
    negativeSignals: ["venta manual claro"],
    requiresExplicitResolution: false,
    precedence: 85,
  },
  "Soporte enrolamiento Laptop": {
    label: "Soporte enrolamiento Laptop",
    definition: "Soporte técnico específico para enrolar una laptop o computador portátil.",
    positiveSignals: ["enrolamiento laptop", "enrolar laptop", "portátil", "computador", "pc"],
    aliases: ["soporte laptop"],
    negativeSignals: ["celular", "smartphone", "enrolamiento móvil"],
    requiresExplicitResolution: false,
    precedence: 90,
  },
  "Revision de credito": {
    label: "Revision de credito",
    definition: "Solicitud de revisión manual, estudio o validación de cupo/aprobación de crédito.",
    positiveSignals: ["revisión de crédito", "estudio de crédito", "validar cupo", "por qué fue rechazado", "aprobación de crédito"],
    aliases: ["revisión cupo", "validar crédito"],
    negativeSignals: ["prórroga", "recompra"],
    requiresExplicitResolution: false,
    precedence: 65,
  },
  "Numero De Cliente y Contrato": {
    label: "Numero De Cliente y Contrato",
    definition: "Consulta del número de cliente, ID de contrato o referencia de crédito.",
    positiveSignals: ["número de cliente", "número de contrato", "id de contrato", "código de cliente"],
    aliases: ["datos de contrato"],
    negativeSignals: ["estado de cuenta"],
    requiresExplicitResolution: false,
    precedence: 70,
  },
  "Soporte de ventas (Enrolamiento)": {
    label: "Soporte de ventas (Enrolamiento)",
    definition: "Asistencia en el proceso de enrolamiento de celular/tablet durante una venta (QR, app, MDM).",
    positiveSignals: ["enrolamiento", "enrolar celular", "qr de enrolamiento", "no enrola", "app de enrolamiento"],
    aliases: ["soporte enrolamiento móvil"],
    negativeSignals: ["laptop", "portátil", "cambio de imei", "eliminación de equipos"],
    requiresExplicitResolution: false,
    precedence: 75,
  },
  "Prorroga Otorgada": {
    label: "Prorroga Otorgada",
    definition: "Prórroga de pago explícitamente aprobada, otorgada o concedida al cliente.",
    positiveSignals: ["prórroga otorgada", "prórroga aprobada", "se otorga prórroga", "prórroga autorizada", "prórroga concedida"],
    aliases: ["prórroga aceptada"],
    negativeSignals: ["prórroga rechazada", "no procede", "solicitud sin respuesta"],
    requiresExplicitResolution: true,
    requiredEvidence: "Confirmación explícita de que la prórroga fue otorgada/aprobada.",
    precedence: 95,
  },
  "Prorroga Rechazada": {
    label: "Prorroga Rechazada",
    definition: "Prórroga de pago explícitamente rechazada, negada o denegada.",
    positiveSignals: ["prórroga rechazada", "prórroga negada", "no procede prórroga", "prórroga denegada"],
    aliases: ["prórroga no aprobada"],
    negativeSignals: ["prórroga otorgada", "aprobada", "solicitud sin respuesta"],
    requiresExplicitResolution: true,
    requiredEvidence: "Confirmación explícita de que la prórroga fue rechazada/negada.",
    precedence: 95,
  },
  Devoluciones: {
    label: "Devoluciones",
    definition: "Gestión de devolución de equipo o reversión de compra.",
    positiveSignals: ["devolución", "devolver equipo", "retracto", "anular compra por devolución"],
    aliases: ["retorno de equipo"],
    negativeSignals: ["eliminación de equipos"],
    requiresExplicitResolution: false,
    precedence: 75,
  },
  "Eliminación de Equipos": {
    label: "Eliminación de Equipos",
    definition: "Solicitud de eliminar o dar de baja un equipo del sistema/MDM (ej. venta cancelada o equipo erróneo).",
    positiveSignals: ["eliminación de equipo", "eliminar equipo", "dar de baja equipo", "quitar equipo del sistema"],
    aliases: ["borrar equipo", "baja de equipo"],
    negativeSignals: ["cambio de imei", "desbloqueo", "formateos"],
    requiresExplicitResolution: false,
    precedence: 85,
  },
  "Actualización de datos": {
    label: "Actualización de datos",
    definition: "Actualización de datos personales del cliente (correo, dirección, nombre) distintos al número de celular.",
    positiveSignals: ["actualización de datos", "cambiar correo", "actualizar dirección", "corregir nombre"],
    aliases: ["modificar datos"],
    negativeSignals: ["cambio de número", "cambiar celular"],
    requiresExplicitResolution: false,
    precedence: 55,
  },
  "Error Registro KrdYA": {
    label: "Error Registro KrdYA",
    definition: "Error específico al registrar cliente o venta en KrdYA / KrediYA.",
    positiveSignals: ["error registro krdya", "error al registrar en krdya", "fallo registro krediYa", "no deja registrar cliente"],
    aliases: ["error krdya"],
    negativeSignals: ["venta manual claro", "soporte de venta (plataforma)"],
    requiresExplicitResolution: false,
    precedence: 85,
  },
  "Venta Manual Claro": {
    label: "Venta Manual Claro",
    definition: "Gestión de venta manual para operador/aliado Claro.",
    positiveSignals: ["venta manual claro", "manual claro", "venta claro manual"],
    aliases: ["claro manual"],
    negativeSignals: ["cargue éxito", "error registro krdya"],
    requiresExplicitResolution: false,
    precedence: 90,
  },
  "Apoyo PQR": {
    label: "Apoyo PQR",
    definition: "Soporte para peticiones, quejas o reclamos (PQR) formales.",
    positiveSignals: ["pqr", "queja", "reclamo", "petición", "radicado pqr"],
    aliases: ["soporte pqr"],
    negativeSignals: [],
    requiresExplicitResolution: false,
    precedence: 80,
  },
};

export const REQUIREMENT_CONTEXT = {
  Desbloqueo: {
    synonyms: [
      "desbloqueo",
      "desbloquear equipo",
      "quitar bloqueo",
      "activar equipo ya pagado",
      "pin de bloqueo",
      "clave personal",
      "cliente al día pero sigue bloqueado",
    ],
    exclusions: "NO usar si el motivo es robo, hurto o extravío (usar Bloqueo por robo/perdida).",
  },
  "Cambio De Numero": {
    synonyms: [
      "cambio de número",
      "cambiar teléfono",
      "actualizar celular",
      "nueva línea",
      "cambió de sim",
      "ya no usa ese número",
      "nuevo whatsapp",
    ],
    exclusions: "NO usar si solo piden actualizar correo, dirección o nombre (usar Actualización de datos).",
  },
  "Calendario De Pagos": {
    synonyms: [
      "calendario de pagos",
      "plan de pagos",
      "fechas de pago",
      "fecha de corte",
      "cuándo le toca pagar",
      "próximo pago",
      "cronograma de cuotas",
    ],
    exclusions: "NO usar si preguntan cuánto debe o saldo actual (Estado de cuenta), ni si piden liquidar todo (Pago total Anticipado).",
  },
  "Estado de cuenta": {
    synonyms: [
      "estado de cuenta",
      "cuánto debe",
      "saldo pendiente",
      "saldo actual",
      "saldo restante",
      "valor de la cuota",
      "cuántas cuotas lleva",
      "cuotas pendientes",
      "cuotas pagadas",
    ],
    exclusions: "NO usar si envían comprobante para aplicar pago (Registro de pago), ni si piden liquidar todo (Pago total Anticipado) o convenio (Acuerdo de pago).",
  },
  "Paz y salvo": {
    synonyms: [
      "paz y salvo",
      "certificado de paz y salvo",
      "carta de cancelación",
      "constancia de deuda saldada",
      "ya terminó de pagar",
    ],
    exclusions: "NO usar si apenas solicita el monto para liquidar la deuda (Pago total Anticipado).",
  },
  "Pago total Anticipado": {
    synonyms: [
      "pago total anticipado",
      "liquidar todo",
      "cancelar totalidad",
      "total para cancelar",
      "saldo para cancelar todo",
      "liquidación total",
    ],
    exclusions: "NO usar si solo consulta saldo o cuota (Estado de cuenta) o si ya pagó y pide certificado (Paz y salvo).",
  },
  "Cambio de Imei y enrolamiento": {
    synonyms: [
      "enrolar",
      "reenrolar",
      "validar si está enrolado",
      "actualizar IMEI",
      "no enrolado",
      "cambio de IMEI",
      "IMEI errado",
      "corregir IMEI",
    ],
    exclusions: "NO usar si piden liberar/desvincular/quitar enrolamiento/baja de equipo (Eliminación de Equipos), ni si mencionan laptop/portátil/PC (Soporte enrolamiento Laptop).",
  },
  "Acuerdo de pago": {
    synonyms: [
      "acuerdo de pago",
      "convenio de pago",
      "refinanciación",
      "pactar cuotas",
      "negociación de deuda",
    ],
    exclusions: "NO usar si solo pregunta fechas normales (Calendario De Pagos) o si envía comprobante (Registro de pago).",
  },
  "Bloqueo por robo/perdida": {
    synonyms: [
      "robo",
      "hurto",
      "robaron",
      "pérdida",
      "extravío",
      "se perdió el equipo",
      "bloquear por robo",
    ],
    exclusions: "NO usar si piden desbloquear o activar un equipo (Desbloqueo).",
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
      "aplicar abono",
    ],
    exclusions: "NO usar si solo pregunta saldo/cuotas (Estado de cuenta) o si pide liquidar todo (Pago total Anticipado).",
  },
  Formateos: {
    synonyms: [
      "formateo",
      "formatear",
      "hard reset",
      "restablecer de fábrica",
      "reiniciar de fábrica",
    ],
    exclusions: "NO usar si es liberación definitiva o baja del equipo (Eliminación de Equipos).",
  },
  "Código OTP": {
    synonyms: [
      "código OTP",
      "OTP",
      "código de verificación",
      "no llega el código",
      "reenviar código",
      "token SMS",
    ],
    exclusions: "NO usar si es PIN o clave de desbloqueo de pantalla (Desbloqueo).",
  },
  "Consulta Cambio Por Garantía": {
    synonyms: [
      "cambio por garantía",
      "garantía del equipo",
      "falla de fábrica",
      "reemplazo por garantía",
    ],
    exclusions: "NO usar si es devolución o retracto de compra (Devoluciones).",
  },
  "Soporte de venta (Plataforma)": {
    synonyms: [
      "soporte de venta",
      "error en plataforma",
      "falla en plataforma",
      "instancia de venta",
      "portal de ventas",
      "no deja avanzar la venta",
    ],
    exclusions: "Separar de Venta Manual Claro si menciona Claro o carga manual. No usar si es específicamente enrolamiento o Error Registro KrdYA.",
  },
  Recompra: {
    synonyms: [
      "recompra",
      "retanqueo",
      "segundo crédito",
      "renovar crédito",
      "habilitar recompra",
    ],
    exclusions: "NO usar si es revisión inicial de cupo/estudio de crédito (Revision de credito).",
  },
  "Cargue Éxito": {
    synonyms: [
      "cargue éxito",
      "carga éxito",
      "venta éxito",
      "almacenes éxito",
      "error cargue éxito",
    ],
    exclusions: "Solo para cargues o ventas asociadas a Éxito.",
  },
  "Soporte enrolamiento Laptop": {
    synonyms: [
      "enrolamiento laptop",
      "laptop",
      "portátil",
      "computador",
      "PC",
      "notebook",
    ],
    exclusions: "Usar SIEMPRE que el enrolamiento o soporte sea sobre portátil, laptop o PC, separándolo de Soporte de ventas (Enrolamiento).",
  },
  "Revision de credito": {
    synonyms: [
      "revisión de crédito",
      "estudio de crédito",
      "validar cupo",
      "por qué salió rechazado",
      "revisión de cupo",
    ],
    exclusions: "NO usar si es segundo crédito de cliente existente (Recompra).",
  },
  "Numero De Cliente y Contrato": {
    synonyms: [
      "número de cliente",
      "número de contrato",
      "id de cliente",
      "consultar contrato",
      "código de cliente",
    ],
    exclusions: "NO usar si solo pregunta saldo (Estado de cuenta).",
  },
  "Soporte de ventas (Enrolamiento)": {
    synonyms: [
      "soporte de ventas enrolamiento",
      "ayuda con enrolamiento en venta",
      "QR de enrolamiento",
      "app de enrolamiento",
      "proceso de enrolamiento",
    ],
    exclusions: "NO usar si menciona portátil/laptop/PC (Soporte enrolamiento Laptop), ni si trata de actualizar/validar IMEI (Cambio de Imei y enrolamiento), ni si pide liberar/quitar enrolamiento (Eliminación de Equipos).",
  },
  "Prorroga Otorgada": {
    synonyms: [
      "prórroga otorgada",
      "prórroga aprobada",
      "se aprueba prórroga",
      "prórroga autorizada",
      "prórroga concedida",
    ],
    exclusions: "EXIGIR confirmación explícita de aprobación/otorgamiento. Si solo es solicitud sin resolución, devolver ''.",
  },
  "Prorroga Rechazada": {
    synonyms: [
      "prórroga rechazada",
      "prórroga negada",
      "prórroga denegada",
      "no procede prórroga",
      "prórroga no aprobada",
    ],
    exclusions: "EXIGIR confirmación explícita de rechazo/negación. Si solo es solicitud sin resolución, devolver ''.",
  },
  Devoluciones: {
    synonyms: [
      "devolución",
      "devoluciones",
      "retracto",
      "cliente devuelve equipo",
      "reversar venta",
    ],
    exclusions: "NO usar si es reemplazo por falla técnica (Consulta Cambio Por Garantía).",
  },
  "Eliminación de Equipos": {
    synonyms: [
      "liberación de equipo",
      "liberar equipo",
      "desvincular",
      "quitar enrolamiento",
      "baja de equipo",
      "eliminar equipo",
    ],
    exclusions: "EXCLUIR si es solo enrolar, activar o cambiar/actualizar IMEI.",
  },
  "Actualización de datos": {
    synonyms: [
      "actualización de datos",
      "actualizar correo",
      "cambiar email",
      "corregir nombre",
      "actualizar dirección",
    ],
    exclusions: "NO usar si es cambio de número celular/WhatsApp (Cambio De Numero).",
  },
  "Error Registro KrdYA": {
    synonyms: [
      "error registro KrdYA",
      "error al registrar en KrdYA",
      "no deja registrar en KrdYA",
      "falla registro KrdYA",
    ],
    exclusions: "NO usar para errores generales del portal de ventas sin registro KrdYA (Soporte de venta (Plataforma)).",
  },
  "Venta Manual Claro": {
    synonyms: [
      "venta manual claro",
      "carga manual claro",
      "claro manual",
      "subir venta claro",
    ],
    exclusions: "Separar explícitamente de Soporte de venta (Plataforma) si menciona Claro o carga manual.",
  },
  "Apoyo PQR": {
    synonyms: [
      "PQR",
      "apoyo PQR",
      "queja",
      "reclamo",
      "derecho de petición",
      "superintendencia",
    ],
    exclusions: "NO usar para consultas operativas normales sin queja/reclamo formal.",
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

export function matchValidRequerimiento(rawValue) {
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

/**
 * Clasifica un caso de WhatsApp (cédula, país y requerimiento) con diccionario semántico y reglas estrictas.
 */
export async function classifyWhatsappCase({
  chatTitle = "",
  selectedText = "",
  primaryText = "",
  contextText = "",
  quotedText = "",
  recentMessages = [],
  hasImageAttachment = false,
}) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY no configurada en el servidor");
  }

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
    const info = RICH_REQUIREMENT_TAXONOMY[cat];
    if (!info) return `- "${cat}"`;
    return `- "${info.label}" (precedence=${info.precedence}, requiresExplicitResolution=${info.requiresExplicitResolution}): ${info.definition} | Señales+: [${info.positiveSignals.join(", ")}] | Aliases: [${info.aliases.join(", ")}] | Señales-: [${info.negativeSignals.join(", ")}]${info.requiredEvidence ? ` | Evidencia requerida: ${info.requiredEvidence}` : ""}`;
  }).join("\n");

  const imageNote = hasImageAttachment
    ? typeof hasImageAttachment === "string"
      ? `Sí (${hasImageAttachment})`
      : "Sí (el mensaje/hilo incluye imagen, foto, QR o captura adjunta)"
    : "No";

  const prompt = `Eres un clasificador experto de soporte IT para tiendas KrediYA en Colombia, Argentina y Ecuador.
Analiza el texto seleccionado, mensaje citado, mensaje principal, mensajes recientes y si hay adjunto visual para extraer los datos del caso.

REGLAS ESTRICTAS:
1. "cedula": Extrae el número de documento/cédula/DNI del cliente (6 a 11 dígitos, solo números, sin puntos ni espacios). NO confundas la cédula con un IMEI (15 dígitos) ni con un número de celular (ej. 10 dígitos que empiezan por 3 en Colombia o con prefijo +57). Prioriza "Texto seleccionado" y "Mensaje principal". Si no hay cédula en el caso, devuelve "".
2. "pais": Deduce entre "Colombia", "Argentina" o "Ecuador" según el nombre del grupo, prefijos telefónicos (+57 Colombia, +54 Argentina, +593 Ecuador) o jerga/tiendas (Claro, Éxito, WOM, Tigo -> Colombia; DNI -> Argentina).
3. "requerimiento": Elige EXACTAMENTE UNA opción de la lista cerrada o "" si no hay evidencia suficiente:
${JSON.stringify(["", ...VALID_REQUERIMIENTOS])}
4. "confidence": Número entre 0 y 1 indicando tu confianza en "requerimiento" (si no hay evidencia clara, usa < 0.65).
5. "evidenceSpan": Cita textual breve (máximo 140 caracteres) del mensaje que justifica el requerimiento elegido, o "" si no hay evidencia.
6. "needsManualReview": true si hay ambigüedad, falta evidencia suficiente, confidence < 0.65, o es una prórroga sin resolución explícita; false en caso contrario.
7. "reason": Explicación breve (1 frase) de por qué se eligió ese requerimiento o por qué requiere revisión manual.
8. REGLA ESTRICTA PARA PRÓRROGAS:
   - Solo asigna "Prorroga Otorgada" si hay confirmación explícita de otorgada/aprobada/autorizada/concedida.
   - Solo asigna "Prorroga Rechazada" si hay confirmación explícita de rechazada/negada/denegada/no procede.
   - Si solo dice "para una prórroga" o solicitud sin resolución, devuelve "" en "requerimiento", needsManualReview=true y confidence < 0.65.

DICCIONARIO SEMÁNTICO Y DESAMBIGUACIÓN:
${dictionaryText}

Nombre del grupo/chat: "${chatTitle}"
Adjunto visual (foto/QR/captura): ${imageNote}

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

  const response = await ai.models.generateContent({
    model: EXTRACTION_MODEL,
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    config: {
      temperature: 0.1,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          cedula: { type: Type.STRING },
          pais: {
            type: Type.STRING,
            enum: ["Colombia", "Argentina", "Ecuador"],
          },
          requerimiento: {
            type: Type.STRING,
            enum: ["", ...VALID_REQUERIMIENTOS],
          },
          confidence: { type: Type.NUMBER },
          evidenceSpan: { type: Type.STRING },
          needsManualReview: { type: Type.BOOLEAN },
          reason: { type: Type.STRING },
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
  });

  const parsed = JSON.parse(response.text || "{}");
  const confidence =
    typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence)
      ? Math.max(0, Math.min(1, parsed.confidence))
      : 0;
  let requerimiento = matchValidRequerimiento(parsed.requerimiento);
  const evidenceSpan =
    typeof parsed.evidenceSpan === "string" ? parsed.evidenceSpan.trim() : "";
  const reason = typeof parsed.reason === "string" ? parsed.reason.trim() : "";

  const isProrrogaCategory =
    requerimiento === "Prorroga Otorgada" ||
    requerimiento === "Prorroga Rechazada";
  const prorrogaSinResolucion =
    /\bprorroga\b/.test(normalizeMatchText(fullCaseText)) &&
    !hasProrrogaResolution(fullCaseText);

  let needsManualReview = Boolean(parsed.needsManualReview);
  if (
    !requerimiento ||
    confidence < 0.65 ||
    prorrogaSinResolucion ||
    (isProrrogaCategory && !hasProrrogaResolution(fullCaseText)) ||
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
