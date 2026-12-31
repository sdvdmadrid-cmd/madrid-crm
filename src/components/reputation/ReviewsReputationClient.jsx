"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPlacesSessionToken } from "@/lib/places-session-core";
import Link from "next/link";
import { apiFetch, getJsonOrThrow } from "@/lib/client-auth";
import PremiumPageShell from "@/components/workspace/PremiumPageShell";
import PlatformZoneBanner from "@/components/workspace/PlatformZoneBanner";
import SocialNetworkIcon from "@/components/site/SocialNetworkIcon";
import { PUBLIC_SOCIAL_NETWORKS } from "@/lib/public-social-links";
import ws from "@/styles/workspace-dark.module.css";
import rep from "./reputation.module.css";

const PLATFORMS = [
  "google",
  "yelp",
  "facebook",
  "instagram",
  "tiktok",
  "houzz",
  "angi",
  "thumbtack",
  "manual",
  "other",
];

export default function ReviewsReputationClient() {
  const [tab, setTab] = useState("connect");
  const [reviews, setReviews] = useState([]);
  const [social, setSocial] = useState([]);
  const [sources, setSources] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [googlePlaceId, setGooglePlaceId] = useState("");
  const [googleProfileUrl, setGoogleProfileUrl] = useState("");
  const [googleSearch, setGoogleSearch] = useState("");
  const [placeSuggestions, setPlaceSuggestions] = useState([]);
  const [yelpUrl, setYelpUrl] = useState("");
  const placesSessionRef = useRef("");

  const [importUrl, setImportUrl] = useState("");
  const [importText, setImportText] = useState("");
  const [importAuthor, setImportAuthor] = useState("");
  const [importRating, setImportRating] = useState("5");
  const [importPlatform, setImportPlatform] = useState("google");
  const [importShowOnWebsite, setImportShowOnWebsite] = useState(true);
  const [reviewSearch, setReviewSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [revRes, socRes, srcRes] = await Promise.all([
        apiFetch("/api/reputation/reviews"),
        apiFetch("/api/reputation/social"),
        apiFetch("/api/reputation/sources"),
      ]);
      const revJson = await getJsonOrThrow(revRes, "Failed to load reviews");
      const socJson = await getJsonOrThrow(socRes, "Failed to load social");
      const srcJson = srcRes.ok ? await srcRes.json() : { data: null };
      setReviews(Array.isArray(revJson.data) ? revJson.data : []);
      setSocial(Array.isArray(socJson.data) ? socJson.data : []);
      const src = srcJson.data || null;
      setSources(src);
      setGooglePlaceId(src?.googlePlaceId || "");
      setGoogleProfileUrl(src?.googleProfileUrl || "");
      setYelpUrl(src?.yelpProfileUrl || "");
    } catch (err) {
      setError(err.message || "Load failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const q = googleSearch.trim();
    if (q.length < 3) {
      setPlaceSuggestions([]);
      return undefined;
    }
    if (!placesSessionRef.current) {
      placesSessionRef.current = createPlacesSessionToken();
    }
    const sessionToken = placesSessionRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch(
          `/api/places/autocomplete?input=${encodeURIComponent(q)}&type=establishment&sessionToken=${encodeURIComponent(sessionToken)}`,
        );
        const json = await res.json();
        setPlaceSuggestions(Array.isArray(json.predictions) ? json.predictions : []);
      } catch {
        setPlaceSuggestions([]);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [googleSearch]);

  const patchReview = async (id, patch) => {
    const res = await apiFetch(`/api/reputation/reviews/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    await getJsonOrThrow(res, "Update failed");
    await load();
  };

  const saveSources = async () => {
    setError("");
    setNotice("");
    try {
      const res = await apiFetch("/api/reputation/sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          googlePlaceId,
          googleProfileUrl,
          yelpProfileUrl: yelpUrl,
        }),
      });
      await getJsonOrThrow(res, "Save failed");
      setNotice("Saved Google and Yelp links. They can appear on your public website.");
      await load();
    } catch (err) {
      setError(err.message || "Save failed");
    }
  };

  const runSync = async (platforms) => {
    setSyncing(true);
    setError("");
    setNotice("");
    try {
      const res = await apiFetch("/api/reputation/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platforms }),
      });
      const json = await getJsonOrThrow(res, "Sync failed");
      const r = json.data?.results || {};
      const parts = [];
      if (r.google?.ok) parts.push(`Google: ${r.google.count || 0} reviews`);
      else if (r.google?.error) parts.push(`Google: ${r.google.error}`);
      if (r.yelp?.ok) parts.push(`Yelp: ${r.yelp.count || 0} reviews`);
      else if (r.yelp?.error) parts.push(`Yelp: ${r.yelp.error}`);
      setNotice(parts.length ? parts.join(" · ") : "Sync complete.");
      if (json.data?.sources) setSources(json.data.sources);
      await load();
    } catch (err) {
      setError(err.message || "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const handleImport = async () => {
    setError("");
    setNotice("");
    try {
      const res = await apiFetch("/api/reputation/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceUrl: importUrl,
          platform: importPlatform,
          authorName: importAuthor || "Customer",
          rating: Number(importRating) || 5,
          reviewText: importText,
          showOnWebsite: importShowOnWebsite,
          mode: "paste",
        }),
      });
      const json = await getJsonOrThrow(res, "Import failed");
      setNotice(
        importShowOnWebsite
          ? `Published ${json.imported || 1} review(s) on your public website.`
          : `Saved ${json.imported || 1} review(s) privately.`,
      );
      setImportText("");
      setImportAuthor("");
      await load();
    } catch (err) {
      setError(err.message || "Import failed");
    }
  };

  const saveSocial = async (platform, profileUrl) => {
    setError("");
    try {
      const res = await apiFetch("/api/reputation/social", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, profileUrl, displayOnWebsite: true }),
      });
      await getJsonOrThrow(res, "Save failed");
      setNotice("Social link saved — appears on your public website.");
      await load();
    } catch (err) {
      setError(err.message || "Save failed");
    }
  };

  const syncAvailability = sources?.syncAvailability ?? {
    google: false,
    yelp: false,
    any: false,
    all: false,
  };
  const syncDisabled = !syncAvailability.any;
  const publishedCount = reviews.filter((r) => r.showOnWebsite && !r.hidden).length;
  const filteredReviews = useMemo(() => {
    const q = reviewSearch.trim().toLowerCase();
    if (!q) return reviews;
    return reviews.filter((r) => {
      const hay = [r.authorName, r.reviewText, r.platform].join(" ").toLowerCase();
      return hay.includes(q);
    });
  }, [reviews, reviewSearch]);
  const lastSync = sources?.lastSyncAt
    ? new Date(sources.lastSyncAt).toLocaleString()
    : "Never";

  return (
    <PremiumPageShell
      title="Reviews & Reputation"
      subtitle="Bring reviews from Google, Yelp, or anywhere else, choose which ones to show, and publish them on your public website."
    >
      <PlatformZoneBanner zone="private" />
      {notice ? <div className={ws.noticeSuccess}>{notice}</div> : null}
      {error ? <div className={ws.noticeErrorBlock}>{error}</div> : null}

      <div className={rep.tabs}>
        <button
          type="button"
          data-testid="reputation-tab-connect"
          className={tab === "connect" ? rep.tabActive : rep.tab}
          onClick={() => setTab("connect")}
        >
          Connect & import
        </button>
        <button
          type="button"
          data-testid="reputation-tab-reviews"
          className={tab === "reviews" ? rep.tabActive : rep.tab}
          onClick={() => setTab("reviews")}
        >
          Reviews ({publishedCount} on site)
        </button>
        <button
          type="button"
          data-testid="reputation-tab-social"
          className={tab === "social" ? rep.tabActive : rep.tab}
          onClick={() => setTab("social")}
        >
          Social links
        </button>
      </div>

      {loading ? <p className={rep.muted}>Loading…</p> : null}

      {!loading && tab === "connect" ? (
        <div className={rep.connectGrid}>
          {syncDisabled ? (
            <div className={rep.syncUnavailableBanner} role="status">
              <strong>Live Google and Yelp sync is not available yet</strong>
              <p>
                Paste your Google and Yelp profile URLs, then add the reviews you already have.
                Those reviews can appear on your public website. FieldBase does not invent a
                successful Google or Yelp sync when live import is unavailable.
              </p>
            </div>
          ) : null}

          <div className={rep.importCard}>
            <h3>Google Business</h3>
            <p className={rep.muted}>
              Paste your Google profile URL. If live sync is available, you can also search and
              pull recent public reviews.
            </p>
            <input
              className={rep.input}
              placeholder="https://g.page/your-business or Google Maps URL"
              value={googleProfileUrl}
              onChange={(e) => setGoogleProfileUrl(e.target.value)}
            />
            {syncAvailability.google ? (
              <>
                <input
                  className={rep.input}
                  placeholder="Search business name + city"
                  value={googleSearch}
                  onChange={(e) => setGoogleSearch(e.target.value)}
                />
                {placeSuggestions.length > 0 ? (
                  <ul className={rep.suggestList}>
                    {placeSuggestions.map((item) => (
                      <li key={item.placeId}>
                        <button
                          type="button"
                          className={rep.suggestBtn}
                          onClick={async () => {
                            const token = placesSessionRef.current;
                            if (token) {
                              try {
                                await apiFetch(
                                  `/api/places/details?placeId=${encodeURIComponent(item.placeId)}&sessionToken=${encodeURIComponent(token)}`,
                                );
                              } catch {
                                /* selection still valid without details */
                              }
                            }
                            placesSessionRef.current = "";
                            setGooglePlaceId(item.placeId);
                            setGoogleSearch(item.description || "");
                            setPlaceSuggestions([]);
                          }}
                        >
                          {item.description}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <input
                  className={rep.input}
                  placeholder="Google Place ID (ChIJ…)"
                  value={googlePlaceId}
                  onChange={(e) => setGooglePlaceId(e.target.value)}
                />
              </>
            ) : (
              <p className={rep.muted}>
                Live Google sync is unavailable. Save the profile URL and paste reviews below.
              </p>
            )}
          </div>

          <div className={rep.importCard}>
            <h3>Yelp</h3>
            <p className={rep.muted}>
              Paste your Yelp business page URL (yelp.com/biz/…). If live sync is available, Yelp
              can return a few review excerpts.
            </p>
            {!syncAvailability.yelp ? (
              <p className={rep.muted}>
                Live Yelp sync is unavailable. Save the profile URL and paste reviews below.
              </p>
            ) : null}
            <input
              className={rep.input}
              placeholder="https://www.yelp.com/biz/your-business"
              value={yelpUrl}
              onChange={(e) => setYelpUrl(e.target.value)}
            />
          </div>

          <div className={rep.importCard}>
            <h3>Add a review you already have</h3>
            <p className={rep.muted}>
              Copy a review from Google, Yelp, Facebook, Houzz, or any other site. Choose whether
              it shows on your public website.
            </p>
            <input
              className={rep.input}
              placeholder="Original review or profile URL (optional)"
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
            />
            <div className={rep.row}>
              <select
                className={rep.input}
                value={importPlatform}
                onChange={(e) => setImportPlatform(e.target.value)}
              >
                {PLATFORMS.map((platform) => (
                  <option key={platform} value={platform}>
                    {platform}
                  </option>
                ))}
              </select>
              <select
                className={rep.input}
                value={importRating}
                onChange={(e) => setImportRating(e.target.value)}
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} stars
                  </option>
                ))}
              </select>
            </div>
            <input
              className={rep.input}
              placeholder="Customer name"
              value={importAuthor}
              onChange={(e) => setImportAuthor(e.target.value)}
            />
            <textarea
              className={rep.textarea}
              rows={4}
              placeholder="Paste review text here…"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
            />
            <label className={rep.muted} style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <input
                type="checkbox"
                checked={importShowOnWebsite}
                onChange={(e) => setImportShowOnWebsite(e.target.checked)}
              />
              Show this review on the public website
            </label>
            <button
              type="button"
              className={ws.btnPrimary}
              style={{ marginTop: 12 }}
              onClick={handleImport}
            >
              Save review
            </button>
          </div>

          <div className={rep.syncActions}>
            <button type="button" className={ws.btnSecondary} onClick={saveSources}>
              Save connections
            </button>
            <button
              type="button"
              className={ws.btnPrimary}
              disabled={syncing || syncDisabled}
              onClick={() => runSync([])}
            >
              {syncing ? "Syncing…" : "Sync live Google / Yelp"}
            </button>
          </div>
          {sources?.lastSyncAt ? (
            <p className={rep.muted}>
              Last sync: {lastSync}
              {sources?.lastSyncStatus?.google?.error
                ? ` · Google: ${sources.lastSyncStatus.google.error}`
                : null}
              {sources?.lastSyncStatus?.yelp?.error
                ? ` · Yelp: ${sources.lastSyncStatus.yelp.error}`
                : null}
            </p>
          ) : null}
        </div>
      ) : null}

      {!loading && tab === "reviews" ? (
        <>
          <div className={rep.reviewsToolbar}>
            <input
              type="search"
              className={rep.input}
              placeholder="Search reviews…"
              aria-label="Search reviews"
              value={reviewSearch}
              onChange={(e) => setReviewSearch(e.target.value)}
            />
            <Link href="/website" className={`${ws.btnSecondary} ${rep.websiteLink}`}>
              Website builder
            </Link>
          </div>

          <div className={rep.list}>
            {reviews.length === 0 ? (
              <p className={rep.muted}>
                No reviews yet. Paste Google or Yelp links, then add the reviews you already have.
              </p>
            ) : filteredReviews.length === 0 ? (
              <p className={rep.muted}>No reviews match your search.</p>
            ) : (
              filteredReviews.map((review) => (
                <article key={review.id} className={rep.reviewCard} data-testid="review-card">
                  <div className={rep.reviewHead}>
                    <strong>{review.authorName}</strong>
                    <span className={rep.badge}>{review.platform}</span>
                    {review.metadata?.syncSource === "api" ? (
                      <span className={rep.badgePin}>Live sync</span>
                    ) : (
                      <span className={rep.badge}>Imported</span>
                    )}
                    {review.pinned ? <span className={rep.badgePin}>Pinned</span> : null}
                    {!review.showOnWebsite || review.hidden ? (
                      <span className={rep.badgeHide}>Hidden from website</span>
                    ) : (
                      <span className={rep.badgePin}>On website</span>
                    )}
                  </div>
                  <p className={rep.quote}>{review.reviewText}</p>
                  {review.sourceUrl ? (
                    <a href={review.sourceUrl} target="_blank" rel="noreferrer" className={rep.link}>
                      View on {review.platform} →
                    </a>
                  ) : null}
                  <div className={rep.actions}>
                    <button
                      type="button"
                      className={ws.btnSecondary}
                      onClick={() => patchReview(review.id, { pinned: !review.pinned })}
                    >
                      {review.pinned ? "Unpin" : "Pin featured"}
                    </button>
                    <button
                      type="button"
                      className={ws.btnSecondary}
                      onClick={() =>
                        patchReview(review.id, { showOnWebsite: !review.showOnWebsite })
                      }
                    >
                      {review.showOnWebsite ? "Hide from website" : "Show on website"}
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
        </>
      ) : null}

      {!loading && tab === "social" ? (
        <div className={rep.socialGrid}>
          <p className={rep.muted}>
            Paste each company page URL. Empty networks stay hidden on the public website. Icons
            open that page in a new tab.
          </p>
          {PUBLIC_SOCIAL_NETWORKS.map(({ key, label }) => {
            const existing = social.find((s) => s.platform === key);
            return (
              <SocialRow
                key={key}
                platform={key}
                label={label}
                initialUrl={existing?.profileUrl || ""}
                onSave={saveSocial}
              />
            );
          })}
        </div>
      ) : null}
    </PremiumPageShell>
  );
}

function SocialRow({ platform, label, initialUrl, onSave }) {
  const [url, setUrl] = useState(initialUrl);
  useEffect(() => setUrl(initialUrl), [initialUrl]);
  return (
    <div className={rep.socialRow}>
      <label className={rep.socialLabel}>
        <SocialNetworkIcon platform={platform} size={16} />
        {label}
      </label>
      <input
        className={rep.input}
        placeholder="https://"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
      />
      <button type="button" className={ws.btnSecondary} onClick={() => onSave(platform, url)}>
        Save
      </button>
    </div>
  );
}
