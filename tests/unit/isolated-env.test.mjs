import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  connectionRisk,
  isolationProblems,
  requiredOverrides,
} from "../../scripts/isolated-env.mjs";

describe("isolated environment guard", () => {
  it("flags hosted supabase and live stripe without printing the secret", () => {
    assert.equal(
      connectionRisk("https://fhcbnupmdpphzdafmmgd.supabase.co"),
      "hosted-supabase",
    );
    assert.equal(connectionRisk("sk_live_example"), "live-stripe");
    assert.equal(connectionRisk("sk_test_example"), "");
    assert.equal(connectionRisk("http://127.0.0.1:54321"), "");
  });

  it("rejects an isolated file that still points at a remote database", () => {
    const problems = isolationProblems(
      new Map([
        ["NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co"],
        ["STRIPE_SECRET_KEY", "sk_test_ok"],
      ]),
    );
    assert.ok(problems.some((row) => row.key === "NEXT_PUBLIC_SUPABASE_URL"));
  });

  it("requires hosted secrets to be overridden with different local values", () => {
    const source = new Map([
      ["STRIPE_SECRET_KEY", "sk_live_real"],
      ["SESSION_SECRET", "production-session-secret"],
    ]);
    const copied = new Map([
      ["STRIPE_SECRET_KEY", "sk_live_real"],
      ["SESSION_SECRET", "production-session-secret"],
      ["NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321"],
    ]);
    const problems = requiredOverrides(source, copied);
    assert.ok(problems.some((row) => row.reason === "copied-from-source" || row.reason === "override-still-unsafe"));

    const safe = new Map([
      ["STRIPE_SECRET_KEY", "sk_test_isolated_local_only"],
      ["SESSION_SECRET", "isolated-local-session-secret"],
      ["NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321"],
    ]);
    assert.equal(requiredOverrides(source, safe).length, 0);
  });

  it("allows Google Maps/Places keys to be copied into isolated env", () => {
    const source = new Map([
      ["GOOGLE_PLACES_API_KEY", "AIzaSyTestPlacesKeyNotReal1234567890"],
      ["GOOGLE_MAPS_API_KEY", "AIzaSyTestMapsKeyNotReal123456789012"],
      ["NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", "AIzaSyTestMapsKeyNotReal123456789012"],
      ["SESSION_SECRET", "production-session-secret"],
    ]);
    const isolated = new Map([
      ["GOOGLE_PLACES_API_KEY", "AIzaSyTestPlacesKeyNotReal1234567890"],
      ["GOOGLE_MAPS_API_KEY", "AIzaSyTestMapsKeyNotReal123456789012"],
      ["NEXT_PUBLIC_GOOGLE_MAPS_API_KEY", "AIzaSyTestMapsKeyNotReal123456789012"],
      ["SESSION_SECRET", "isolated-local-session-secret"],
      ["NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321"],
    ]);
    const problems = requiredOverrides(source, isolated);
    assert.equal(
      problems.filter((row) => /GOOGLE/i.test(row.key)).length,
      0,
    );
  });
});
