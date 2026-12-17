function normalizeText(value) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function dismissDraftDialogIfPresent() {
  const dialogs = document.querySelectorAll('[role="dialog"]');
  for (const dialog of dialogs) {
    const text = normalizeText(dialog.innerText || dialog.textContent || "");
    if (
      text.includes("borrador") ||
      text.includes("draft") ||
      text.includes("restaurar") ||
      text.includes("restore")
    ) {
      const buttons = dialog.querySelectorAll('button, [role="button"]');
      for (const btn of buttons) {
        const label = normalizeText(btn.innerText || btn.textContent || "");
        if (
          label.includes("descartar") ||
          label.includes("discard") ||
          label.includes("cerrar") ||
          label.includes("cancelar") ||
          label.includes("no")
        ) {
          btn.click();
          return true;
        }
      }
    }
  }
  return false;
}

function getCheckboxLabelText(box) {
  const parts = [
    box.getAttribute("aria-label"),
    box.getAttribute("data-answer-value"),
    box.getAttribute("data-params"),
    box.getAttribute("title"),
  ];

  const labelledBy = box.getAttribute("aria-labelledby");
  if (labelledBy) {
    for (const id of labelledBy.split(/\s+/)) {
      const el = document.getElementById(id);
      if (el) parts.push(el.innerText || el.textContent);
    }
  }

  if (box.id) {
    const labelEl = document.querySelector(`label[for="${CSS.escape(box.id)}"]`);
    if (labelEl) parts.push(labelEl.innerText || labelEl.textContent);
  }

  return normalizeText(parts.filter(Boolean).join(" "));
}

function isBoxChecked(box) {
  if (box.tagName === "INPUT" && box.type === "checkbox") {
    return Boolean(box.checked);
  }
  return box.getAttribute("aria-checked") === "true";
}

function autoCheckEmailBox() {
  const checkboxes = document.querySelectorAll(
    '[role="checkbox"], input[type="checkbox"]',
  );

  for (const box of checkboxes) {
    const label = getCheckboxLabelText(box);
    const container = box.closest(
      '[role="listitem"], [data-params], form, div',
    );
    const containerText = normalizeText(
      container?.innerText || container?.textContent || "",
    );

    const isEmailCheckbox =
      label.includes("registrar") ||
      label.includes("correo electronico") ||
      label.includes("incluira en mi respuesta") ||
      containerText.includes("como el correo electronico que se incluira") ||
      containerText.includes("se incluira en mi respuesta") ||
      (containerText.includes("correo electronico") &&
        containerText.includes("registrar"));

    if (isEmailCheckbox) {
      if (!isBoxChecked(box)) {
        box.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        box.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        box.click();
        box.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return isBoxChecked(box);
    }
  }

  return false;
}

function initFormsAutoFill() {
  let completed = false;
  let intervalId = null;
  let observer = null;

  const finish = () => {
    completed = true;
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  };

  const runChecks = () => {
    if (completed) return true;
    dismissDraftDialogIfPresent();
    const emailDone = autoCheckEmailBox();
    if (emailDone) {
      finish();
      return true;
    }
    return false;
  };

  if (runChecks()) return;

  let attempts = 0;
  intervalId = setInterval(() => {
    attempts++;
    if (runChecks() || attempts >= 40) {
      finish();
    }
  }, 250);

  if (document.body) {
    observer = new MutationObserver(() => {
      runChecks();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }
}

initFormsAutoFill();
