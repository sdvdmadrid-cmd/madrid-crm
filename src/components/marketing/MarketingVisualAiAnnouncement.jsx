"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";
import "@/i18n";

/** Visual-quotes promo band below the main hero (not replacing it). */
export default function MarketingVisualAiAnnouncement() {
  const { t } = useTranslation();

  return (
    <section
      id="visual-quotes"
      className="px-6 py-10"
      style={{
        background: "#1e293b",
        borderTop: "1px solid rgba(148,163,184,0.15)",
      }}
      data-testid="marketing-visual-ai-announcement"
    >
      <div className="max-w-7xl mx-auto flex flex-col lg:flex-row items-start lg:items-center gap-8">
        <div className="flex-1 min-w-0">
          <span
            className="inline-block text-xs font-bold uppercase tracking-wide px-3 py-1 rounded-full mb-3"
            style={{ background: "rgba(245,158,11,0.2)", color: "#fcd34d", border: "1px solid rgba(251,191,36,0.35)" }}
          >
            {t("marketingVisualAi.badge")}
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight mb-3">
            {t("marketingVisualAi.title")}
          </h2>
          <p className="text-base mb-4 max-w-2xl" style={{ color: "#94a3b8", lineHeight: 1.5 }}>
            {t("marketingVisualAi.lead")}
          </p>
          <ol className="text-sm mb-5 max-w-2xl space-y-2" style={{ color: "#cbd5e1", lineHeight: 1.45, paddingLeft: "1.1rem" }}>
            <li>{t("marketingVisualAi.step1")}</li>
            <li>{t("marketingVisualAi.step2")}</li>
            <li>{t("marketingVisualAi.step3")}</li>
          </ol>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/login?mode=register"
              className="font-bold text-sm px-5 py-2.5 rounded-md"
              style={{ background: "#1d4ed8", color: "#fff" }}
            >
              {t("marketingVisualAi.ctaTrial")}
            </Link>
            <Link
              href="/login?mode=register"
              className="font-bold text-sm px-5 py-2.5 rounded-md bg-white/10 hover:bg-white/15"
              style={{ color: "#fff" }}
            >
              {t("marketingVisualAi.ctaLearn")}
            </Link>
          </div>
          <p className="text-xs mt-4 max-w-2xl" style={{ color: "#64748b" }}>
            {t("marketingVisualAi.footnote")}
          </p>
        </div>
        <div
          className="w-full lg:max-w-sm shrink-0 rounded-xl overflow-hidden border"
          style={{ borderColor: "rgba(96,165,250,0.35)", background: "rgba(15,23,42,0.6)" }}
        >
          <div className="px-3 py-1.5 text-xs font-semibold" style={{ color: "#94a3b8", background: "rgba(30,41,59,0.9)" }}>
            {t("marketingVisualAi.mockLabel")}
          </div>
          <p className="px-4 py-4 text-sm" style={{ color: "#e2e8f0", lineHeight: 1.5 }}>
            {t("marketingVisualAi.mockCaption")}
          </p>
        </div>
      </div>
    </section>
  );
}