import assert from "node:assert/strict";
import test from "node:test";
import {
  detectPlatformFromUrl,
  isPublishableReview,
  listPublicSocialItems,
  normalizePublicHttpUrl,
  normalizeSocialLinks,
  normalizeSocialPlatformKey,
  selectPublicReviews,
  serializePublicReview,
} from "../../src/lib/public-social-links.js";

test("normalizePublicHttpUrl adds https and rejects unsafe schemes", () => {
  assert.equal(
    normalizePublicHttpUrl("facebook.com/acme-roofing"),
    "https://facebook.com/acme-roofing",
  );
  assert.equal(
    normalizePublicHttpUrl("https://www.instagram.com/acme/"),
    "https://www.instagram.com/acme/",
  );
  assert.equal(normalizePublicHttpUrl("javascript:alert(1)"), "");
  assert.equal(normalizePublicHttpUrl("data:text/html,hi"), "");
  assert.equal(normalizePublicHttpUrl("ftp://example.com/page"), "");
  assert.equal(normalizePublicHttpUrl("https://user:pass@evil.example/x"), "");
  assert.equal(normalizePublicHttpUrl(""), "");
});

test("normalizeSocialLinks keeps only filled networks and google fallback", () => {
  const links = normalizeSocialLinks(
    {
      facebook: "facebook.com/acme",
      instagram: "",
      twitter: "x.com/acme",
      yelp: "javascript:alert(1)",
    },
    { googleReviewsUrl: "g.page/acme-roofing" },
  );
  assert.equal(links.facebook, "https://facebook.com/acme");
  assert.equal(links.twitter, "https://x.com/acme");
  assert.equal(links.instagram, "");
  assert.equal(links.yelp, "");
  assert.equal(links.google, "https://g.page/acme-roofing");
});

test("listPublicSocialItems hides empty networks", () => {
  const items = listPublicSocialItems({
    facebook: "https://facebook.com/acme",
    instagram: "",
    twitter: "https://x.com/acme",
  });
  assert.deepEqual(
    items.map((item) => item.key),
    ["facebook", "twitter"],
  );
  assert.ok(items.every((item) => item.href.startsWith("https://")));
});

test("detectPlatformFromUrl recognizes X, Google, and Yelp", () => {
  assert.equal(detectPlatformFromUrl("https://x.com/acme"), "twitter");
  assert.equal(detectPlatformFromUrl("https://twitter.com/acme"), "twitter");
  assert.equal(detectPlatformFromUrl("https://maps.google.com/?cid=1"), "google");
  assert.equal(detectPlatformFromUrl("https://www.yelp.com/biz/acme"), "yelp");
  assert.equal(normalizeSocialPlatformKey("x"), "twitter");
});

test("isPublishableReview uses show-on-website flags, not API sync", () => {
  assert.equal(
    isPublishableReview({
      reviewText: "Great work",
      showOnWebsite: true,
      hidden: false,
      verified: false,
      metadata: { syncSource: "manual" },
    }),
    true,
  );
  assert.equal(
    isPublishableReview({
      review_text: "Hidden",
      show_on_website: true,
      hidden: true,
    }),
    false,
  );
  assert.equal(
    isPublishableReview({
      reviewText: "Keep private",
      showOnWebsite: false,
      hidden: false,
    }),
    false,
  );
});

test("selectPublicReviews strips tenant fields and keeps source links", () => {
  const { reviews, stats } = selectPublicReviews([
    {
      id: "r1",
      tenantId: "tenant-secret",
      platform: "google",
      sourceUrl: "maps.google.com/?cid=99",
      authorName: "Pat",
      rating: 5,
      reviewText: "On time and clean.",
      showOnWebsite: true,
      hidden: false,
      verified: false,
      metadata: { syncSource: "manual" },
    },
    {
      id: "r2",
      tenant_id: "tenant-secret",
      platform: "yelp",
      review_text: "Private note",
      show_on_website: false,
      hidden: false,
    },
  ]);

  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].sourceUrl, "https://maps.google.com/?cid=99");
  assert.equal(reviews[0].tenantId, undefined);
  assert.equal(reviews[0].metadata, undefined);
  assert.equal(stats.count, 1);
  assert.equal(stats.averageRating, 5);
  assert.equal(serializePublicReview({ reviewText: "" }), null);
});
