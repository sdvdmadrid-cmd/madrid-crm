/** Open the one FieldBase contractor assistant with optional page context. */
export function openWorkspaceAssistant(detail = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("fieldbase:open-workspace-agent", {
      detail: detail && typeof detail === "object" ? detail : {},
    }),
  );
}

export function collectWorkspacePageSnapshot() {
  if (typeof window === "undefined") return null;
  const calculator =
    typeof window.__fieldbaseEstimateWizardSnapshot === "function"
      ? window.__fieldbaseEstimateWizardSnapshot()
      : null;
  const editor =
    typeof window.__fieldbaseEstimateEditorSnapshot === "function"
      ? window.__fieldbaseEstimateEditorSnapshot()
      : null;
  const invoice =
    typeof window.__fieldbaseInvoiceSnapshot === "function"
      ? window.__fieldbaseInvoiceSnapshot()
      : null;
  if (!calculator && !editor && !invoice) return null;
  return {
    calculator: calculator || null,
    editor: editor || null,
    invoice: invoice || null,
  };
}
