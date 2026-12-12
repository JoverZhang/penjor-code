import { assert, describe, it } from "@effect/vitest";

import { archiveName, newerTag } from "./PenjorUpdate.ts";

describe("Penjor update selection", () => {
  it("never treats an unrelated release or a republished older build as an upgrade", () => {
    const current = "v0.1.16-jover.20261212.9";
    const newer = "v0.1.16-jover.20261212.10";
    const tags = [
      "v0.1.16-nightly.20261214.6117",
      "v1.0.0",
      "v0.1.16-jover.20261212.8",
      newer,
      current,
    ];
    assert.equal(newerTag("jover", current, tags), newer);
    assert.isUndefined(newerTag("jover", newer, tags));
    assert.equal(archiveName(newer), "Penjor-Code-0.1.16-jover.20261212.10-arm64.zip");
    assert.throws(() => archiveName(newer + "/../../other"));
  });
  it("rejects a Nightly with a later date and a regressing run number", () => {
    assert.throws(() =>
      newerTag("nightly", "v0.1.16-nightly.20261212.6106", ["v0.1.16-nightly.20261213.6093"]),
    );
  });
});
