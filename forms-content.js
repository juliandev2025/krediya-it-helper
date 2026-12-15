function autoCheckEmailBox() {
  const checkboxes = document.querySelectorAll('[role="checkbox"]');

  for (const box of checkboxes) {
    const label = (box.getAttribute("aria-label") || "").toLowerCase();
    const containerText = (
      box.closest('[role="listitem"], div')?.innerText || ""
    ).toLowerCase();

    const isEmailCheckbox =
      label.includes("registrar") ||
      label.includes("correo") ||
      containerText.includes("como el correo electrónico que se incluirá");

    if (isEmailCheckbox) {
      if (box.getAttribute("aria-checked") === "false") {
        box.click();
      }
      return true;
    }
  }
  return false;
}

if (!autoCheckEmailBox()) {
  let attempts = 0;
  const interval = setInterval(() => {
    attempts++;
    if (autoCheckEmailBox() || attempts >= 15) {
      clearInterval(interval);
    }
  }, 250);
}
