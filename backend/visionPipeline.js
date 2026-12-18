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

/**
 * Clasifica un caso de WhatsApp (cédula, país y requerimiento) con reglas estrictas para prórrogas.
 */
export async function classifyWhatsappCase({
  chatTitle = "",
  selectedText = "",
  primaryText = "",
  contextText = "",
}) {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY no configurada en el servidor");
  }

  const prompt = `Eres un clasificador experto de soporte IT para tiendas KrediYA en Colombia, Argentina y Ecuador.
Analiza el texto seleccionado, el mensaje principal y el contexto del chat de WhatsApp (incluyendo mensajes reenviados) para extraer los datos del caso.

REGLAS ESTRICTAS:
1. "cedula": Extrae el número de documento/cédula/DNI del cliente (6 a 11 dígitos, solo números, sin puntos ni espacios). NO confundas la cédula con un IMEI (15 dígitos) ni con un número de celular (ej. 10 dígitos que empiezan por 3 en Colombia o con prefijo +57). Prioriza "Texto seleccionado" y "Mensaje principal". Si no hay cédula en el caso, devuelve "".
2. "pais": Deduce entre "Colombia", "Argentina" o "Ecuador" según el nombre del grupo, prefijos telefónicos (+57 Colombia, +54 Argentina, +593 Ecuador) o jerga/tiendas (Claro, Éxito, WOM, Tigo -> Colombia; DNI -> Argentina).
3. "requerimiento": Elige EXACTAMENTE UNA opción de esta lista cerrada que mejor describa la gestión real del caso, o "" si no hay resolución/evidencia suficiente:
${JSON.stringify(["", ...VALID_REQUERIMIENTOS])}
4. REGLA ESTRICTA PARA PRÓRROGAS:
   - Solo asigna "Prorroga Otorgada" si hay evidencia explícita de aprobación, otorgamiento, autorización o concesión en el texto o hilo (ej. "prórroga otorgada", "se aprueba prórroga", "autorizada", "concedida").
   - Solo asigna "Prorroga Rechazada" si hay evidencia explícita de rechazo, negación o denegación en el texto o hilo (ej. "prórroga rechazada", "negada", "denegada", "no procede", "no aprobada").
   - Si solo dice "para una prórroga", "solicito prórroga" o menciona una prórroga sin resolución explícita, devuelve "" en "requerimiento". NO adivines ni asumas Otorgada o Rechazada.

Nombre del grupo/chat: "${chatTitle}"

Texto seleccionado por el asesor:
"""
${selectedText}
"""

Mensaje principal (prioridad alta):
"""
${primaryText}
"""

Contexto cercano en el hilo (incluye mensajes reenviados):
"""
${contextText}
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
        },
        required: ["cedula", "pais", "requerimiento"],
      },
    },
  });

  const parsed = JSON.parse(response.text || "{}");
  return {
    cedula: typeof parsed.cedula === "string" ? parsed.cedula.trim() : "",
    pais: ["Colombia", "Argentina", "Ecuador"].includes(parsed.pais)
      ? parsed.pais
      : "",
    requerimiento: VALID_REQUERIMIENTOS.includes(parsed.requerimiento)
      ? parsed.requerimiento
      : "",
  };
}
