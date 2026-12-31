const ICONS = {
  facebook: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M14 9h3V6h-3c-2.2 0-4 1.8-4 4v2H8v3h2v7h3v-7h2.6l.4-3H13v-2c0-.6.4-1 1-1z"
      />
    </svg>
  ),
  instagram: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M8 3h8a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5zm8 2H8a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V8a3 3 0 0 0-3-3zm-4 3.2A3.8 3.8 0 1 1 8.2 12 3.8 3.8 0 0 1 12 8.2zm0 2A1.8 1.8 0 1 0 13.8 12 1.8 1.8 0 0 0 12 10.2zM17.2 7a1 1 0 1 1-1 1 1 1 0 0 1 1-1z"
      />
    </svg>
  ),
  twitter: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M4 4h4.2l4 5.5L16.8 4H20l-6.2 7.2L20.2 20H16l-4.3-5.9L7.2 20H4l6.6-7.6L4 4z"
      />
    </svg>
  ),
  tiktok: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M14 3h2.2c.3 2.4 1.8 4.2 4.3 4.6v2.3c-1.5-.1-2.9-.6-4.1-1.5v6.4A5.8 5.8 0 1 1 9.2 9.1v2.5a3.3 3.3 0 1 0 2.6 3.2V3z"
      />
    </svg>
  ),
  youtube: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M22 12.2s0-3.2-.4-4.6a2.8 2.8 0 0 0-2-2C17.8 5.2 12 5.2 12 5.2s-5.8 0-7.6.4a2.8 2.8 0 0 0-2 2C2 9 2 12.2 2 12.2s0 3.2.4 4.6a2.8 2.8 0 0 0 2 2c1.8.4 7.6.4 7.6.4s5.8 0 7.6-.4a2.8 2.8 0 0 0 2-2c.4-1.4.4-4.6.4-4.6zM10 15.2V9.2l5.2 3-5.2 3z"
      />
    </svg>
  ),
  linkedin: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M6.5 9H4v11h2.5V9zM5.2 4A1.6 1.6 0 1 0 5.2 7.2 1.6 1.6 0 0 0 5.2 4zM20 20h-2.5v-5.6c0-1.8-.7-2.4-1.8-2.4s-2 .9-2 2.5V20H11V9h2.4v1.5A3.4 3.4 0 0 1 16.4 9c2.3 0 3.6 1.4 3.6 4.4V20z"
      />
    </svg>
  ),
  google: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"
      />
      <path
        fill="currentColor"
        d="M12 22c2.7 0 5-1 6.6-2.5l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"
      />
      <path
        fill="currentColor"
        d="M6.4 13.9A6 6 0 0 1 6.1 12c0-.7.1-1.3.3-1.9V7.5H3.1A10 10 0 0 0 2 12c0 1.6.4 3.1 1.1 4.5l3.3-2.6z"
      />
      <path
        fill="currentColor"
        d="M12 6.1c1.5 0 2.8.5 3.8 1.5l2.8-2.8A10 10 0 0 0 12 2 10 10 0 0 0 3.1 7.5l3.3 2.6C7.2 7.8 9.4 6.1 12 6.1z"
      />
    </svg>
  ),
  yelp: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12.2 3.2 10 11.4 4.4 8.7c-.8 1.8-.4 3.3.8 4.2l5.2 1.2-3.7 5.4c1.6 1 3.2.8 4.2-.5L13 13.8l6.2.8c.3-2-.7-3.4-2.2-4.1L13.4 12 16.8 5c-1.6-.8-3.2-.8-4.6.2z"
      />
    </svg>
  ),
  houzz: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M4 20V9.5L12 4l8 5.5V20h-6.2v-6.2H10.2V20H4z" />
    </svg>
  ),
  angi: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 3 4 20h3.2l1.3-3h7l1.3 3H20L12 3zm-2.2 11.2L12 8.8l2.2 5.4H9.8z"
      />
    </svg>
  ),
  thumbtack: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 3a6 6 0 0 1 6 6c0 4.2-6 12-6 12S6 13.2 6 9a6 6 0 0 1 6-6zm0 8.2A2.2 2.2 0 1 0 9.8 9 2.2 2.2 0 0 0 12 11.2z"
      />
    </svg>
  ),
};

export default function SocialNetworkIcon({ platform, size = 18 }) {
  const key = String(platform || "").toLowerCase() === "x" ? "twitter" : platform;
  return (
    <span
      style={{
        display: "inline-flex",
        width: size,
        height: size,
        lineHeight: 0,
      }}
    >
      {ICONS[key] || ICONS.google}
    </span>
  );
}
