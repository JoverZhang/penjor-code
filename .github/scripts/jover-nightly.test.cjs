const assert = require("node:assert/strict");
const test = require("node:test");
const { checkAdvance, checkAssets } = require("./jover-nightly.cjs");

const tag = "v0.1.16-nightly.20261212.6106";
const pin = { upstreamTag: tag, upstreamCommit: "a".repeat(40) };
const release = {
  tag_name: tag,
  draft: false,
  prerelease: true,
  published_at: "2026-12-12T09:48:49Z",
  assets: [
    "SHA256SUMS",
    "T3-Code-0.1.16-nightly.20261212.6106-arm64.dmg",
    "t3-0.1.16-nightly.20261212.6106-linux-x64.tar.gz",
  ].map((name) => ({ name, state: "uploaded", size: 1 })),
};
test("requires a published Nightly with the Linux x64 archive, the Mac DMG and checksums", () => {
  checkAssets(tag, release);
  for (const patch of [
    { draft: true },
    { published_at: null },
    { prerelease: false },
    { tag_name: tag.replace("nightly", "preview") },
  ]) {
    assert.throws(() => checkAssets(tag, { ...release, ...patch }), /published Nightly/);
  }
  for (const skipped of release.assets) {
    assert.throws(
      () =>
        checkAssets(tag, {
          ...release,
          assets: release.assets.filter((asset) => asset !== skipped),
        }),
      /Missing/,
    );
  }
});
test("rejects retagging, older Nightlies and a later date with an older run number", async () => {
  await checkAdvance(pin, tag, pin.upstreamCommit);
  await checkAdvance(pin, "v0.1.16-nightly.20261213.6107", "b".repeat(40));
  await assert.rejects(checkAdvance(pin, tag, "b".repeat(40)), /moved/);
  for (const old of [
    "v0.1.16-nightly.20261212.6093",
    "v0.1.16-nightly.20261213.6093",
    "v0.1.15-nightly.20261214.6200",
  ]) {
    await assert.rejects(checkAdvance(pin, old, "c".repeat(40)), /newer nightly/);
  }
});

test("does not reuse a published Jover version when rebuilding the same pin", () => {
  const { nextVersion } = require("./jover-candidate.cjs");
  const previous = "0.1.16-jover.20261212.4";
  assert.equal(
    nextVersion(previous, tag, "20261212", ["v0.1.16-jover.20261212.9"]),
    "0.1.16-jover.20261212.10",
  );
  assert.equal(nextVersion(previous, tag, "20261213", []), "0.1.16-jover.20261213.1");
  assert.throws(() => nextVersion(previous, tag, "20261211", []), /regressed/);
});
