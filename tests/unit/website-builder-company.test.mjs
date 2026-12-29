import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getCompanyCityLine,
  normalizeWebsiteCompanyProfile,
} from "../../src/lib/website-builder-company.js";

describe("website builder company profile", () => {
  it("normalizes snake_case profile fields", () => {
    const normalized = normalizeWebsiteCompanyProfile({
      company_name: "Acme Concrete",
      business_type: "concrete",
      business_address: "123 Main St, Austin, TX 78701",
      phone: "512-555-0100",
    });
    assert.equal(normalized.companyName, "Acme Concrete");
    assert.equal(normalized.businessType, "concrete");
    assert.equal(normalized.businessAddress, "123 Main St, Austin, TX 78701");
    assert.equal(normalized.businessCity, "Austin");
  });

  it("parses city from address when businessCity missing", () => {
    assert.equal(
      getCompanyCityLine({ businessAddress: "900 Oak Rd, Dallas, TX" }),
      "Dallas",
    );
  });
});