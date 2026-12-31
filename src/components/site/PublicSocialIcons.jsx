import { listPublicSocialItems } from "@/lib/public-social-links";
import SocialNetworkIcon from "@/components/site/SocialNetworkIcon";

export default function PublicSocialIcons({
  socialLinks = {},
  googleReviewsUrl = "",
  variant = "footer",
}) {
  const items = listPublicSocialItems(socialLinks, { googleReviewsUrl });
  if (!items.length) return null;

  const isNav = variant === "nav";
  return (
    <div
      className={isNav ? "ps-social-icons ps-social-icons-nav" : "ps-social-icons"}
      data-testid="public-social-icons"
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: isNav ? 6 : 8,
        alignItems: "center",
      }}
    >
      {items.map((item) => (
        <a
          key={item.key}
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={item.label}
          title={item.label}
          data-social={item.key}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: isNav ? 32 : 36,
            height: isNav ? 32 : 36,
            borderRadius: 999,
            border: isNav
              ? "1px solid rgba(255,255,255,0.18)"
              : "1px solid rgba(255,255,255,0.15)",
            color: "#e2e8f0",
            textDecoration: "none",
            background: isNav ? "rgba(255,255,255,0.04)" : "transparent",
          }}
        >
          <SocialNetworkIcon platform={item.key} size={isNav ? 16 : 18} />
        </a>
      ))}
    </div>
  );
}
