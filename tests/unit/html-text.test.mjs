import test from "node:test";
import assert from "node:assert/strict";
import {
  buildContractorLeadNotificationHtml,
  escapeHtml,
  escapeUrl,
  jsonForScript,
} from "../../src/lib/html-text.js";

test("escapeHtml neutralizes markup in email and page text", () => {
  const raw = `Ann <script>alert("x")</script> & Co`;
  const escaped = escapeHtml(raw);
  assert.equal(escaped.includes("<script>"), false);
  assert.match(escaped, /&lt;script&gt;/);
  assert.match(escaped, /&quot;/);
  assert.match(escaped, /&amp;/);
});

test("escapeUrl allows http(s) and drops other schemes", () => {
  assert.equal(
    escapeUrl("https://fieldbaseapp.net/lead-inbox?x=1&y=2"),
    "https://fieldbaseapp.net/lead-inbox?x=1&amp;y=2",
  );
  assert.equal(escapeUrl("javascript:alert(1)"), "");
  assert.equal(escapeUrl("data:text/html,<script>"), "");
  assert.equal(escapeUrl("/lead-inbox"), "");
});

test("public lead email escapes the visitor message and name", () => {
  const html = buildContractorLeadNotificationHtml({
    leadName: `<img src=x onerror=alert(1)>`,
    leadEmail: `a@b.com"><script>`,
    description: `Hello</div><a href="javascript:alert(1)">pay</a>`,
    leadInboxUrl: "https://fieldbaseapp.net/lead-inbox",
    slug: "madrid",
  });
  assert.equal(html.includes("<script>"), false);
  assert.equal(html.includes("<img"), false);
  assert.equal(html.includes('href="javascript:'), false);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&lt;a href=&quot;javascript:alert\(1\)&quot;&gt;/);
  assert.match(html, /href="https:\/\/fieldbaseapp\.net\/lead-inbox"/);
});

test("jsonForScript cannot close the surrounding script tag", () => {
  const html = jsonForScript({
    name: `Madrid</script><script>alert(1)`,
    note: "a & b",
  });
  assert.equal(html.includes("</script>"), false);
  assert.match(html, /\\u003c\/script\\u003e/);
  assert.match(html, /\\u0026/);
});
