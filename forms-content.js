function normalizeText(value) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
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

function autoSelectAdvisor(formLabel) {
  if (!formLabel) return true;
  const targetLabel = normalizeText(formLabel);
  const questions = document.querySelectorAll('[role="listitem"]');

  for (const question of questions) {
    const heading = normalizeText(
      question.querySelector('[role="heading"]')?.innerText ||
        question.innerText ||
        "",
    );

    if (!heading.includes("asesor")) continue;

    const radios = question.querySelectorAll('[role="radio"]');
    if (radios.length === 0) continue;

    const alreadyChecked = Array.from(radios).some(
      (r) => r.getAttribute("aria-checked") === "true",
    );
    if (alreadyChecked) return true;

    for (const radio of radios) {
      const radioLabel = normalizeText(
        radio.getAttribute("data-value") ||
          radio.getAttribute("aria-label") ||
          radio.innerText ||
          "",
      );

      if (radioLabel === targetLabel) {
        radio.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        radio.click();
        radio.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        radio.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      }
    }
  }

  return false;
}

function initFormsAutoFill(formLabel) {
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
    const emailDone = autoCheckEmailBox();
    const advisorDone = autoSelectAdvisor(formLabel);
    if (emailDone && advisorDone) {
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

chrome.runtime.sendMessage({ type: "AUTH_GET_SESSION" }, (res) => {
  const formLabel =
    !chrome.runtime.lastError && res?.ok ? res.data?.formLabel : "";
  initFormsAutoFill(formLabel);
});
