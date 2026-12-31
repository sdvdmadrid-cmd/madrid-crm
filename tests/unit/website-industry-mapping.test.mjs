import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return {
        url: "data:text/javascript,export default {};",
        shortCircuit: true,
      };
    }
    if (specifier.startsWith("@/")) {
      const target = resolve(workspaceRoot, "src", specifier.slice(2));
      const candidates = [target, `${target}.js`, `${target}.jsx`];
      const match = candidates.find((candidate) => existsSync(candidate));
      if (match) {
        return {
          url: pathToFileURL(match).href,
          shortCircuit: true,
        };
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  getWebsiteBuilderPack,
  resolveWebsiteIndustryFromProfile,
  resolveWebsiteIndustryKey,
} = await import("../../src/lib/website-builder-industry.js");
const { groupProfessionMenuItems } = await import("../../src/lib/trade-profession-menu.js");

describe("website industry mapping for hauling", () => {
  it("maps semi hauling names and keys to the semi_hauling pack", () => {
    assert.equal(resolveWebsiteIndustryKey("semi_hauling"), "semi_hauling");
    assert.equal(resolveWebsiteIndustryKey("semi hauling"), "semi_hauling");
    assert.equal(resolveWebsiteIndustryKey("semi-hauling"), "semi_hauling");
    assert.equal(resolveWebsiteIndustryKey("dump truck hauling"), "semi_hauling");
    assert.equal(getWebsiteBuilderPack("semi_hauling").key, "semi_hauling");
    assert.equal(
      resolveWebsiteIndustryFromProfile({ companyName: "Semi Hauling LLC" }),
      "semi_hauling",
    );
    assert.equal(
      resolveWebsiteIndustryFromProfile({ companyName: "Dump Truck Hauling Co" }),
      "semi_hauling",
    );
  });

  it("keeps junk and debris on junk_removal unless the text is clearly semi hauling", () => {
    assert.equal(resolveWebsiteIndustryKey("junk_removal"), "junk_removal");
    assert.equal(
      resolveWebsiteIndustryFromProfile({ companyName: "City Junk Removal" }),
      "junk_removal",
    );
    assert.equal(
      resolveWebsiteIndustryFromProfile({ companyName: "Debris Removal Pros" }),
      "junk_removal",
    );
    assert.equal(
      resolveWebsiteIndustryFromProfile({ companyName: "Acme Hauling" }),
      "junk_removal",
    );
    assert.notEqual(
      resolveWebsiteIndustryFromProfile({ companyName: "Semi Hauling LLC" }),
      "junk_removal",
    );
  });

  it("groups Semi hauling separately from Junk removal in the profession menu", () => {
    const grouped = groupProfessionMenuItems(
      [
        { value: "semi_hauling", label: "Semi Hauling" },
        { value: "junk_removal", label: "Junk Removal / Hauling" },
        { value: "excavation", label: "Excavation" },
      ],
      "semi",
    );
    const hauling = grouped.find((group) => group.id === "hauling");
    assert.ok(hauling);
    assert.deepEqual(
      hauling.items.map((item) => item.value),
      ["semi_hauling"],
    );
  });
});
