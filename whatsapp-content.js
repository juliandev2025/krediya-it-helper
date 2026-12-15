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

    const chatTitle = getActiveChatTitle();
    const main = document.querySelector("#main");
    if (!main) {
      return {
        ok: true,
        chatTitle,
        primaryText: "",
        contextText: "",
        source: "sin_chat_abierto",
      };
    }

    const allRows = [...main.querySelectorAll('div[role="row"]')];
    const selection = window.getSelection();
    const selectedText = selection?.toString()?.trim() || "";

    let anchorRow = null;
    if (selection && selection.rangeCount > 0 && selectedText) {
      const startNode = selection.getRangeAt(0).startContainer;
      const startEl =
        startNode.nodeType === Node.ELEMENT_NODE
          ? startNode
          : startNode.parentElement;
      anchorRow = startEl?.closest('div[role="row"]');
    }

    if (anchorRow && allRows.includes(anchorRow)) {
      const idx = allRows.indexOf(anchorRow);
      const anchorData = parseMessageRow(anchorRow);
      const targetAuthor = anchorData?.author;
      const contextBlocks = [];

      for (let i = Math.max(0, idx - 4); i < idx; i++) {
        const parsed = parseMessageRow(allRows[i]);
        if (
          parsed &&
          (!targetAuthor || !parsed.author || parsed.author === targetAuthor)
        ) {
          contextBlocks.push(parsed.text);
        }
      }

      if (anchorData?.text) {
        contextBlocks.push(anchorData.text);
      }

      const snippetToMatch = selectedText.slice(0, 25).toLowerCase();
      for (let i = idx + 1; i <= Math.min(allRows.length - 1, idx + 6); i++) {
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

      return {
        ok: true,
        chatTitle,
        primaryText: `${selectedText}\n${anchorData?.text || ""}`,
        contextText: contextBlocks.join("\n---\n"),
        source: "hilo_contextual",
      };
    }

    const recentBlocks = allRows
      .slice(-10)
      .map((r) => parseMessageRow(r)?.text)
      .filter(Boolean);

    return {
      ok: true,
      chatTitle,
      primaryText: recentBlocks.slice(-4).join("\n"),
      contextText: recentBlocks.join("\n---\n"),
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
