import assert from "node:assert/strict";
import test from "node:test";
import {
  SESSION_COOKIE_NAME,
  cookieHeaderHasSession,
  sessionAudienceAccepted,
  sessionIssuerAccepted,
  sessionJwtAudience,
  sessionJwtIssuer,
} from "../../src/lib/session-cookie.js";

test("new sessions use the FieldBase cookie and issuer", () => {
  assert.match(SESSION_COOKIE_NAME, /fieldbase_session$/);
  assert.equal(sessionJwtIssuer(), "fieldbase");
  assert.equal(sessionJwtAudience(), "fieldbase-users");
});

test("older session cookies and tokens are still recognized", () => {
  assert.equal(cookieHeaderHasSession("madrid_session=abc"), true);
  assert.equal(cookieHeaderHasSession("__Host-fieldbase_session=abc"), true);
  assert.equal(cookieHeaderHasSession("other=abc"), false);
  assert.equal(sessionIssuerAccepted("madrid-app"), true);
  assert.equal(sessionIssuerAccepted("fieldbase"), true);
  assert.equal(sessionIssuerAccepted("someone-else"), false);
  assert.equal(sessionAudienceAccepted("madrid-app-users"), true);
  assert.equal(sessionAudienceAccepted("fieldbase-users"), true);
});
