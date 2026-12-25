import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import cors from "cors";
import { createClient } from "@supabase/supabase-js";
import {
  parseImageDataUrl,
  extractStructuredFromImage,
  embedCaseMetadata,
  runVisionQueryPipeline,
  classifyWhatsappCase,
} from "./visionPipeline.js";

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_DOMAINS = (
  process.env.ALLOWED_DOMAINS ||
  process.env.ALLOWED_DOMAIN ||
  "krediya.com.co,stilakrediya.mx"
)
  .split(",")
  .map((domain) => domain.toLowerCase().trim())
  .filter(Boolean);
const STORAGE_BUCKET =
  process.env.SUPABASE_STORAGE_BUCKET || "b2b-reference-images";

const SUPABASE_URL = (process.env.SUPABASE_URL || "").trim();
const SUPABASE_SERVICE_ROLE_KEY = (
  process.env.SUPABASE_SERVICE_ROLE_KEY || ""
).trim();

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    "[Supabase] Configuración incompleta en variables de entorno:",
    !SUPABASE_URL ? "falta SUPABASE_URL" : "",
    !SUPABASE_SERVICE_ROLE_KEY ? "falta SUPABASE_SERVICE_ROLE_KEY" : "",
  );
}

const supabase =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      })
    : null;

const app = express();
app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        origin.startsWith("chrome-extension://") ||
        origin.startsWith("http://localhost:") ||
        origin.startsWith("http://127.0.0.1:")
      ) {
        return callback(null, true);
      }
      return callback(new Error("Origen no permitido por CORS"));
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);
app.use(express.json({ limit: "12mb" }));

function ensureSupabaseClient(res) {
  if (!supabase) {
    res.status(500).json({
      error: "Configuración de Supabase incompleta en el servidor",
    });
    return false;
  }
  return true;
}

async function uploadImageToStorage(imageDataUrl, folder = "cases") {
  const { mimeType, data } = parseImageDataUrl(imageDataUrl);
  if (!data) {
    throw new Error("Imagen base64 inválida o vacía");
  }

  const buffer = Buffer.from(data, "base64");
  const ext = mimeType.includes("png")
    ? "png"
    : mimeType.includes("jpeg") || mimeType.includes("jpg")
      ? "jpg"
      : "webp";
  const storagePath = `${folder}/${Date.now()}-${crypto.randomUUID()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, buffer, {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`Error subiendo imagen a Storage: ${uploadError.message}`);
  }

  const { data: publicData } = supabase.storage
    .from(STORAGE_BUCKET)
    .getPublicUrl(storagePath);

  return {
    imageUrl: publicData.publicUrl,
    storagePath,
  };
}

/**
 * Middleware de autenticación corporativa Google Workspace + lista blanca en b2b_users.
 */
async function authenticateWorkspace(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  if (!token) {
    return res.status(401).json({ error: "Token Bearer requerido" });
  }

  if (!ensureSupabaseClient(res)) {
    console.error(
      "[Auth] Cliente Supabase no inicializado (faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY).",
    );
    return;
  }

  try {
    let resp;
    try {
      resp = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (netErr) {
      console.error(
        `[Auth] Error de red consultando Google userinfo: ${netErr.message}`,
      );
      return res.status(502).json({
        error: "Error de red verificando token con Google",
      });
    }

    if (!resp.ok) {
      return res
        .status(401)
        .json({ error: "Token de Google inválido o expirado" });
    }

    const userInfo = await resp.json();
    const email = (userInfo.email || "").toLowerCase().trim();
    const hd = (userInfo.hd || "").toLowerCase().trim();

    if (
      userInfo.email_verified !== true ||
      !ALLOWED_DOMAINS.includes(hd) ||
      !ALLOWED_DOMAINS.some((domain) => email.endsWith(`@${domain}`))
    ) {
      const allowedText = ALLOWED_DOMAINS.map((d) => `@${d}`).join(" o ");
      return res.status(403).json({
        error: `Acceso restringido a cuentas verificadas ${allowedText}`,
      });
    }

    const { data: user, error: userError } = await supabase
      .from("b2b_users")
      .select("email, full_name, form_label, role, active")
      .eq("email", email)
      .maybeSingle();

    if (userError) {
      const msg = userError.message || "";
      const isApiKeyErr = /invalid api key|jwt|unauthorized|401/i.test(msg);
      const isNetErr = /fetch failed|enotfound|econnrefused|network/i.test(msg);
      if (isApiKeyErr) {
        console.error(
          "[Auth/Supabase] Error de clave API (revisar SUPABASE_SERVICE_ROLE_KEY).",
        );
      } else if (isNetErr) {
        console.error(
          `[Auth/Supabase] Error de red/conectividad hacia Supabase: ${msg}`,
        );
      } else {
        console.error(`[Auth/Supabase] Error consultando b2b_users: ${msg}`);
      }
      throw new Error(`Error consultando b2b_users: ${msg}`);
    }

    if (!user || user.active !== true) {
      console.warn(
        `[Auth] Usuario no autorizado o inactivo en b2b_users: ${email}`,
      );
      return res.status(403).json({
        error: "Usuario no autorizado o inactivo en la lista blanca B2B",
      });
    }

    req.user = {
      email: user.email,
      fullName: user.full_name,
      formLabel: user.form_label,
      role: user.role,
    };
    next();
  } catch (err) {
    res.status(500).json({ error: `Error de autenticación: ${err.message}` });
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== "Administrador") {
    return res.status(403).json({ error: "Requiere rol Administrador" });
  }
  next();
}

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/me", authenticateWorkspace, (req, res) => {
  res.json({ ok: true, user: req.user });
});

app.post(
  "/api/cases/classify",
  authenticateWorkspace,
  async (req, res) => {
    try {
      if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
        return res.status(400).json({
          error: "Request body inválido: se esperaba un objeto JSON",
        });
      }

      const {
        chatTitle = "",
        selectedText = "",
        primaryText = "",
        contextText = "",
        quotedText = "",
        recentMessages = [],
        hasImageAttachment = false,
      } = req.body;

      const stringFields = {
        chatTitle,
        selectedText,
        primaryText,
        contextText,
        quotedText,
      };
      for (const [field, value] of Object.entries(stringFields)) {
        if (value !== undefined && value !== null && typeof value !== "string") {
          return res.status(400).json({
            error: `Campo inválido: '${field}' debe ser string`,
          });
        }
      }

      if (
        recentMessages !== undefined &&
        recentMessages !== null &&
        !Array.isArray(recentMessages)
      ) {
        return res.status(400).json({
          error: "Campo inválido: 'recentMessages' debe ser un arreglo de strings",
        });
      }

      const cleanChatTitle = String(chatTitle ?? "").trim();
      const cleanSelectedText = String(selectedText ?? "").trim();
      const cleanPrimaryText = String(primaryText ?? "").trim();
      const cleanContextText = String(contextText ?? "").trim();
      const cleanQuotedText = String(quotedText ?? "").trim();
      const cleanRecentMessages = Array.isArray(recentMessages)
        ? recentMessages
            .map((m) => String(m ?? "").trim())
            .filter(Boolean)
            .slice(-4)
        : [];
      const cleanHasImageAttachment =
        typeof hasImageAttachment === "boolean"
          ? hasImageAttachment
          : typeof hasImageAttachment === "string"
            ? hasImageAttachment.trim()
            : Boolean(hasImageAttachment);

      if (
        !cleanSelectedText &&
        !cleanPrimaryText &&
        !cleanContextText &&
        !cleanQuotedText &&
        cleanRecentMessages.length === 0
      ) {
        return res.status(400).json({
          error:
            "Se requiere texto del caso para clasificar (selectedText, primaryText, contextText, quotedText y recentMessages están vacíos)",
        });
      }

      const result = await classifyWhatsappCase({
        chatTitle: cleanChatTitle,
        selectedText: cleanSelectedText,
        primaryText: cleanPrimaryText,
        contextText: cleanContextText,
        quotedText: cleanQuotedText,
        recentMessages: cleanRecentMessages,
        hasImageAttachment: cleanHasImageAttachment,
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.post("/api/cases/query", authenticateWorkspace, async (req, res) => {
  if (!ensureSupabaseClient(res)) return;
  try {
    const { image } = req.body || {};
    if (!image) {
      return res.status(400).json({ error: "Imagen WebP requerida" });
    }

    const { extracted, verification } = await runVisionQueryPipeline(
      supabase,
      STORAGE_BUCKET,
      image,
    );

    const { data: logRow, error: logError } = await supabase
      .from("b2b_query_logs")
      .insert({
        case_id: verification.match ? verification.caseId : null,
        user_email: req.user.email,
        matched: Boolean(verification.match),
        extracted_json: extracted,
        needs_review: false,
      })
      .select("id")
      .single();

    if (logError) {
      console.warn("No se pudo registrar log de consulta:", logError.message);
    }

    res.json({
      ...verification,
      logId: logRow?.id ?? null,
      extracted,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/cases/feedback", authenticateWorkspace, async (req, res) => {
  if (!ensureSupabaseClient(res)) return;
  try {
    const {
      logId = null,
      caseId = null,
      helpful,
      util,
      image = null,
      extractedJson = null,
      comentario = null,
      needsReview = false,
    } = req.body || {};

    const resolvedHelpful =
      typeof helpful === "boolean"
        ? helpful
        : typeof util === "boolean"
          ? util
          : null;

    if (resolvedHelpful === null && !needsReview) {
      return res.status(400).json({
        error: "Campo 'helpful' (boolean) o 'needsReview' requerido",
      });
    }

    const shouldStoreUnmatched =
      (resolvedHelpful === false || needsReview === true) && Boolean(image);

    let unmatchedImageUrl = null;
    if (shouldStoreUnmatched) {
      const uploaded = await uploadImageToStorage(image, "unmatched");
      unmatchedImageUrl = uploaded.imageUrl;
    }

    if (logId) {
      const updatePayload = {
        helpful: resolvedHelpful,
        needs_review: Boolean(needsReview || resolvedHelpful === false),
        comentario,
      };
      if (caseId !== null) updatePayload.case_id = caseId;
      if (unmatchedImageUrl) {
        updatePayload.unmatched_image_url = unmatchedImageUrl;
      }
      if (extractedJson) updatePayload.extracted_json = extractedJson;

      const { data: updated, error: updateError } = await supabase
        .from("b2b_query_logs")
        .update(updatePayload)
        .eq("id", logId)
        .eq("user_email", req.user.email)
        .select(
          "id, case_id, helpful, unmatched_image_url, needs_review, created_at",
        )
        .maybeSingle();

      if (updateError) {
        throw new Error(updateError.message);
      }
      if (updated) {
        return res.status(201).json({ ok: true, feedback: updated });
      }
    }

    const { data: inserted, error: insertError } = await supabase
      .from("b2b_query_logs")
      .insert({
        case_id: caseId,
        user_email: req.user.email,
        matched: Boolean(caseId),
        helpful: resolvedHelpful,
        unmatched_image_url: unmatchedImageUrl,
        extracted_json: extractedJson,
        comentario,
        needs_review: Boolean(needsReview || resolvedHelpful === false),
      })
      .select(
        "id, case_id, helpful, unmatched_image_url, needs_review, created_at",
      )
      .single();

    if (insertError) {
      throw new Error(insertError.message);
    }

    res.status(201).json({ ok: true, feedback: inserted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get(
  "/api/cases",
  authenticateWorkspace,
  requireAdmin,
  async (_req, res) => {
    if (!ensureSupabaseClient(res)) return;
    try {
      const { data, error } = await supabase
        .from("b2b_support_cases")
        .select(
          "id, titulo, procedimiento, codigos_error, texto_literal, modulo_ui, resumen_visual, image_url, estado, created_by, created_at, updated_at",
        )
        .order("created_at", { ascending: false });

      if (error) {
        throw new Error(error.message);
      }
      res.json({ ok: true, cases: data || [] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.post(
  "/api/cases",
  authenticateWorkspace,
  requireAdmin,
  async (req, res) => {
    if (!ensureSupabaseClient(res)) return;
    let uploadedStoragePath = null;
    try {
      const { titulo, procedimiento, image } = req.body || {};
      if (!titulo || !procedimiento || !image) {
        return res.status(400).json({
          error: "titulo, procedimiento e image son requeridos",
        });
      }

      const { imageUrl, storagePath } = await uploadImageToStorage(
        image,
        "cases",
      );
      uploadedStoragePath = storagePath;

      const extracted = await extractStructuredFromImage(image);
      const embedding = await embedCaseMetadata(extracted);
      const vectorLiteral = `[${embedding.join(",")}]`;

      const { data: created, error: insertError } = await supabase
        .from("b2b_support_cases")
        .insert({
          titulo: titulo.trim(),
          procedimiento: procedimiento.trim(),
          codigos_error: extracted.codigosError || [],
          texto_literal: extracted.textoLiteral || "",
          modulo_ui: extracted.moduloUI || "",
          resumen_visual: extracted.resumenVisual || "",
          image_url: imageUrl,
          storage_path: storagePath,
          embedding: vectorLiteral,
          created_by: req.user.email,
        })
        .select(
          "id, titulo, procedimiento, modulo_ui, codigos_error, image_url, created_at",
        )
        .single();

      if (insertError) {
        throw new Error(insertError.message);
      }

      res.status(201).json({ ok: true, caso: created });
    } catch (err) {
      if (uploadedStoragePath) {
        await supabase.storage
          .from(STORAGE_BUCKET)
          .remove([uploadedStoragePath])
          .catch(() => {});
      }
      res.status(500).json({ error: err.message });
    }
  },
);

app.put(
  "/api/cases/:id",
  authenticateWorkspace,
  requireAdmin,
  async (req, res) => {
    if (!ensureSupabaseClient(res)) return;
    try {
      const { id } = req.params;
      const { titulo, procedimiento, estado, image } = req.body || {};

      const updates = { updated_at: new Date().toISOString() };
      if (typeof titulo === "string" && titulo.trim()) {
        updates.titulo = titulo.trim();
      }
      if (typeof procedimiento === "string" && procedimiento.trim()) {
        updates.procedimiento = procedimiento.trim();
      }
      if (estado === "activo" || estado === "inactivo") {
        updates.estado = estado;
      }

      if (image) {
        const { imageUrl, storagePath } = await uploadImageToStorage(
          image,
          "cases",
        );
        const extracted = await extractStructuredFromImage(image);
        const embedding = await embedCaseMetadata(extracted);
        updates.image_url = imageUrl;
        updates.storage_path = storagePath;
        updates.codigos_error = extracted.codigosError || [];
        updates.texto_literal = extracted.textoLiteral || "";
        updates.modulo_ui = extracted.moduloUI || "";
        updates.resumen_visual = extracted.resumenVisual || "";
        updates.embedding = `[${embedding.join(",")}]`;
      }

      const { data: updated, error: updateError } = await supabase
        .from("b2b_support_cases")
        .update(updates)
        .eq("id", id)
        .select("id, titulo, procedimiento, estado, image_url, updated_at")
        .maybeSingle();

      if (updateError) {
        throw new Error(updateError.message);
      }
      if (!updated) {
        return res.status(404).json({ error: "Caso no encontrado" });
      }

      res.json({ ok: true, caso: updated });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.delete(
  "/api/cases/:id",
  authenticateWorkspace,
  requireAdmin,
  async (req, res) => {
    if (!ensureSupabaseClient(res)) return;
    try {
      const { id } = req.params;
      const { data: existing, error: fetchError } = await supabase
        .from("b2b_support_cases")
        .select("id, storage_path")
        .eq("id", id)
        .maybeSingle();

      if (fetchError) {
        throw new Error(fetchError.message);
      }
      if (!existing) {
        return res.status(404).json({ error: "Caso no encontrado" });
      }

      const { error: deleteError } = await supabase
        .from("b2b_support_cases")
        .delete()
        .eq("id", id);

      if (deleteError) {
        throw new Error(deleteError.message);
      }

      if (existing.storage_path) {
        await supabase.storage
          .from(STORAGE_BUCKET)
          .remove([existing.storage_path])
          .catch(() => {});
      }

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Krediya IT Helper Backend escuchando en puerto ${PORT}`);
  });
}

export default app;
