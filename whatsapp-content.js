window.extractKrediyaWhatsappContext =
  function extractKrediyaWhatsappContext() {
    function extractExactTextWithEmojis(node) {
      if (!node) return "";
      if (node.getAttribute && node.getAttribute("title")) {
        return node.getAttribute("title").trim();
      }

      let result = "";
      const walk = (el) => {
        for (const child of el.childNodes) {
          if (child.nodeType === Node.TEXT_NODE) {
            result += child.nodeValue;
          } else if (child.nodeType === Node.ELEMENT_NODE) {
            if (child.tagName === "IMG" && child.alt) {
              result += child.alt;
            } else {
              walk(child);
            }
          }
        }
      };
      walk(node);
      return result.trim();
    }

    function getActiveChatTitle() {
      const activeSidebarRow = document.querySelector(
        '#pane-side [aria-selected="true"] span[dir="auto"][title]',
      );
      if (activeSidebarRow) {
        const sidebarTitle = extractExactTextWithEmojis(activeSidebarRow);
        if (sidebarTitle) return sidebarTitle;
      }

      const header = document.querySelector("#main header");
      if (!header) return "";

      const titleEl =
        header.querySelector('span[dir="auto"][title]') ||
        header.querySelector('div[role="button"] span[dir="auto"]') ||
        header.querySelector('span[dir="auto"]');

      return extractExactTextWithEmojis(titleEl);
    }

    function parseMessageRow(row) {
      if (!row) return null;
      const copyable = row.querySelector(
        "div.copyable-text[data-pre-plain-text]",
      );
      const prePlain = copyable?.getAttribute("data-pre-plain-text") || "";
      const authorMatch = prePlain.match(/\]\s*([^:]+):\s*$/);
      const author = authorMatch ? authorMatch[1].trim() : "";
      const text = row.innerText?.trim() || "";
      return { row, author, prePlain, text };
    }

    function extractStructuredHints(text) {
      if (!text) return { imei: "", cedula: "", requerimientoHint: "" };

      const imeiLabelMatch = text.match(
        /\bimei[\s.:#-]*([\d\s-]{14,22})\b/i,
      );
      const imeiRawMatch = text.match(/\b(\d{14,16})\b/);
      const rawImeiCandidate = (
        imeiLabelMatch?.[1] ||
        imeiRawMatch?.[1] ||
        ""
      ).replace(/\D/g, "");
      const imei =
        rawImeiCandidate.length >= 14 && rawImeiCandidate.length <= 16
          ? rawImeiCandidate
          : "";

      const withoutImeis = text.replace(/\b\d{14,16}\b/g, " ");
      const explicitCedulaMatch = withoutImeis.match(
        /(?:c\.?c\.?|c[eé]dula|dni|documento|doc)[\s.:#-]*(\d{6,11})\b/i,
      );
      let cedula = explicitCedulaMatch?.[1] || "";
      if (!cedula && !/\bimei\b/i.test(text)) {
        const candidates = [...withoutImeis.matchAll(/\b(\d{6,11})\b/g)].map(
          (m) => m[1],
        );
        cedula =
          candidates.find(
            (num) => !(num.length === 10 && num.startsWith("3")),
          ) || "";
      }

      const normalized = text
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
      let requerimientoHint = "";
      if (
        /(elimin|borr|quit|desvincul|baja|liber).*(equipo|dispositivo|celular|enrol)/.test(
          normalized,
        )
      ) {
        requerimientoHint = "Eliminación de Equipos";
      } else if (
        /\b(laptop|portatil|computador|notebook|pc)\b/.test(normalized) &&
        /enrol/.test(normalized)
      ) {
        requerimientoHint = "Soporte enrolamiento Laptop";
      } else if (
        /imei/.test(normalized) &&
        /(cambi|correg|modific|actualiz|errad|mal)/.test(normalized)
      ) {
        requerimientoHint = "Cambio de Imei y enrolamiento";
      } else if (/enrol/.test(normalized) && /imei/.test(normalized)) {
        requerimientoHint = "Cambio de Imei y enrolamiento";
      } else if (
        /(validar si esta enrol|no enrolado|reenrol)/.test(normalized)
      ) {
        requerimientoHint = "Cambio de Imei y enrolamiento";
      } else if (/imei/.test(normalized) || imei) {
        requerimientoHint = "Cambio de Imei y enrolamiento";
      } else if (/enrol/.test(normalized)) {
        requerimientoHint = "Soporte de ventas (Enrolamiento)";
      }

      return { imei, cedula, requerimientoHint };
    }

    function extractQuotedText(row) {
      if (!row) return "";
      const quotedEl =
        row.querySelector('[data-testid="quoted-message"]') ||
        row.querySelector('div[aria-label*="Mensaje citado"]') ||
        row.querySelector('div[aria-label*="Cita"]') ||
        row.querySelector("span.quoted-mention");
      return quotedEl?.innerText?.trim() || "";
    }

    const chatTitle = getActiveChatTitle();
    const main = document.querySelector("#main");
    if (!main) {
      return {
        ok: true,
        chatTitle,
        primaryText: "",
        contextText: "",
        selectedText: "",
        quotedText: "",
        recentMessages: [],
        hasImageAttachment: false,
        extracted: { imei: "", cedula: "", requerimientoHint: "" },
        source: "sin_chat_abierto",
      };
    }

    const hasImageAttachment = Boolean(
      main.querySelector(
        'img[src^="blob:"], [data-testid="media-url-provider"], canvas',
      ),
    );

    const allRows = [...main.querySelectorAll('div[role="row"]')];
    const selection = window.getSelection();
    const selectedText = selection?.toString()?.trim() || "";

    let selectionInMain = false;
    let anchorRow = null;
    if (selection && selection.rangeCount > 0 && selectedText) {
      const range = selection.getRangeAt(0);
      const startNode = range.startContainer;
      const startEl =
        startNode.nodeType === Node.ELEMENT_NODE
          ? startNode
          : startNode.parentElement;
      selectionInMain = Boolean(startEl && main.contains(startEl));
      if (selectionInMain) {
        anchorRow = startEl.closest('div[role="row"]');
      }
    }

    if (selectionInMain && selectedText) {
      const contextBlocks = [];
      if (anchorRow && allRows.includes(anchorRow)) {
        const idx = allRows.indexOf(anchorRow);
        const anchorData = parseMessageRow(anchorRow);
        const targetAuthor = anchorData?.author;

        for (let i = Math.max(0, idx - 3); i < idx; i++) {
          const parsed = parseMessageRow(allRows[i]);
          if (
            parsed?.text &&
            (!targetAuthor || !parsed.author || parsed.author === targetAuthor)
          ) {
            contextBlocks.push(parsed.text);
          }
        }

        if (anchorData?.text) {
          contextBlocks.push(anchorData.text);
        }

        const snippetToMatch = selectedText.slice(0, 25).toLowerCase();
        for (let i = idx + 1; i <= Math.min(allRows.length - 1, idx + 4); i++) {
          const parsed = parseMessageRow(allRows[i]);
          if (!parsed?.text) continue;
          const sameAuthor = targetAuthor && parsed.author === targetAuthor;
          const quotesThisCase =
            snippetToMatch.length >= 6 &&
            parsed.text.toLowerCase().includes(snippetToMatch);
          if (sameAuthor || quotesThisCase) {
            contextBlocks.push(parsed.text);
          }
        }
      }

      const recentMessages = allRows
        .slice(-8)
        .map((r) => parseMessageRow(r)?.text)
        .filter(Boolean);
      const quotedText = extractQuotedText(anchorRow);
      const extracted = extractStructuredHints(selectedText);
      return {
        ok: true,
        chatTitle,
        primaryText: selectedText,
        contextText: contextBlocks.join("\n---\n") || selectedText,
        selectedText,
        quotedText,
        recentMessages,
        hasImageAttachment,
        extracted,
        source: "seleccion_usuario",
      };
    }

    const recentBlocks = allRows
      .slice(-8)
      .map((r) => parseMessageRow(r)?.text)
      .filter(Boolean);

    const latestRow = allRows[allRows.length - 1] || null;
    const quotedText = extractQuotedText(latestRow);
    const latestPrimary = recentBlocks.slice(-2).join("\n");
    const extracted = extractStructuredHints(latestPrimary);

    return {
      ok: true,
      chatTitle,
      primaryText: latestPrimary,
      contextText: recentBlocks.join("\n---\n"),
      selectedText: "",
      quotedText,
      recentMessages: recentBlocks,
      hasImageAttachment,
      extracted,
      source: "ultimas_burbujas",
    };
  };

if (!window.__krediyaWaListenerAttached) {
  window.__krediyaWaListenerAttached = true;

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === "EXTRACT_WHATSAPP_DATA") {
      sendResponse(window.extractKrediyaWhatsappContext());
    }
  });
}
