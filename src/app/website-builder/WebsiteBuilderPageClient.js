"use client";

import dynamic from "next/dynamic";

const WebsiteBuilderClient = dynamic(
  () => import("@/components/website-builder/WebsiteBuilderClient"),
  {
    ssr: false,
    loading: () => (
      <div className="wb-page-root" style={{ padding: 24 }}>
        <div
          style={{
            margin: "0 auto",
            maxWidth: 420,
            padding: "28px 32px",
            borderRadius: 16,
            border: "1px solid #e5e7eb",
            background: "#fff",
            textAlign: "center",
            color: "#64748b",
          }}
        >
          Loading website builder…
        </div>
      </div>
    ),
  },
);

export default function WebsiteBuilderPageClient() {
  return (
    <div className="wb-page-root">
      <WebsiteBuilderClient />
    </div>
  );
}
