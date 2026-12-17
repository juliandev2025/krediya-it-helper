function normalizeText(value) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function autoCheckEmailBox() {
  const checkboxes = document.querySelectorAll(
    '[role="checkbox"], input[type="checkbox"]',
  );

  for (const box of checkboxes) {
    const label = normalizeText(box.getAttribute("aria-label"));
    const container = box.closest(
      '[role="listitem"], [data-params], form, div',
    );
    const containerText = normalizeText(
      container?.innerText || container?.textContent || "",
    );

    const isEmailCheckbox =
      label.includes("registrar") ||
      label.includes("correo electrónico") ||
      label.includes("correo") ||
      containerText.includes("como el correo electrónico que se incluirá") ||
      containerText.includes("se incluirá en mi respuesta") ||
      (containerText.includes("correo electrónico") &&
        containerText.includes("registrar"));

    if (isEmailCheckbox) {
      const isInputCheckbox =
        box.tagName === "INPUT" && box.type === "checkbox";
      const isChecked = isInputCheckbox
        ? Boolean(box.checked)
        : box.getAttribute("aria-checked") === "true";

      if (!isChecked) {
        box.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        box.click();
        box.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        box.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return true;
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
