export function setDocumentLanguage(locale: string) {
  const root = document.documentElement;
  root.lang = locale;
  root.dir = /^(ar|he|fa|ur)(-|$)/i.test(locale) ? "rtl" : "ltr";
}

/** Step through DOM order in the arrow's visual direction. */
export function inlineStep(key: string) {
  if (key !== "ArrowRight" && key !== "ArrowLeft") return 0;
  return (key === "ArrowLeft") === (document.documentElement.dir === "rtl") ? 1 : -1;
}
