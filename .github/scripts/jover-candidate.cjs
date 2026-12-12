// Runs from the trusted dispatch commit, before installing any dependencies.
// Build the merge tree without checking out or executing the incoming Nightly.
const { execFileSync, spawnSync } = require("node:child_process");
const { appendFileSync } = require("node:fs");
const { checkAdvance } = require("./jover-nightly.cjs");

const pinPath = ".github/jover-release.json";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
function nextVersion(current, tag, date, tags) {
  const match = /^v(\d+\.\d+\.\d+)-nightly\.\d{8}\.\d+$/.exec(tag);
  if (!match || !/^\d{8}$/.test(date)) throw new Error("Invalid release coordinates");
  const prefix = match[1] + "-jover." + date + ".";
  if (current.split("-jover.")[1].slice(0, 8) > date) throw new Error("Release date regressed");
  const versions = [current, ...tags.map((t) => t.slice(1))];
  const last = versions.reduce((max, version) => {
    if (!version.startsWith(prefix)) return max;
    const suffix = version.slice(prefix.length);
    return /^\d+$/.test(suffix) ? Math.max(max, Number(suffix)) : max;
  }, 0);
  if (!Number.isSafeInteger(last + 1)) throw new Error("Invalid release sequence");
  return prefix + (last + 1);
}

function output(name, value) {
  if (/[\r\n]/.test(value)) throw new Error("Invalid workflow output");
  appendFileSync(process.env.GITHUB_OUTPUT, name + "=" + value + "\n");
}

async function prepare({ upstreamTag, upstreamCommit }, mode, expected, date) {
  const current = JSON.parse(git("show", "HEAD:" + pinPath));
  if (!["current", "latest"].includes(mode) || !/^[0-9a-f]{40}$/.test(upstreamCommit)) {
    throw new Error("Invalid build request");
  }
  if (expected && expected !== upstreamTag)
    throw new Error("The offered Nightly has changed. Check again.");
  await checkAdvance(current, upstreamTag, upstreamCommit);
  if (mode === "current" && current.upstreamTag !== upstreamTag)
    throw new Error("Requested pin changed");
  if (mode === "latest" && current.upstreamTag === upstreamTag) return { skipped: true };
  git("merge-base", "--is-ancestor", current.upstreamCommit, "HEAD");
  git("merge-base", "--is-ancestor", current.upstreamCommit, upstreamCommit);
  let parent = git("rev-parse", "HEAD");
  if (current.upstreamCommit !== upstreamCommit) {
    const result = spawnSync(
      "git",
      ["merge-tree", "--write-tree", "--name-only", "-z", parent, upstreamCommit],
      { encoding: "utf8" },
    );
    if (result.status === 1) {
      const files = result.stdout.split("\0\0")[0].split("\0").slice(1);
      return {
        conflicts: files
          .slice(0, 30)
          .map((file) => file.replace(/[^a-zA-Z0-9_./-]/g, "_").slice(0, 200)),
      };
    }
    if (result.status !== 0) throw new Error("Could not compute merge tree");
    const tree = result.stdout.split("\0")[0];
    parent = git(
      "commit-tree",
      tree,
      "-p",
      parent,
      "-p",
      upstreamCommit,
      "-m",
      "Merge published Nightly " + upstreamTag + " into jover",
    );
  }
  const version = nextVersion(
    current.version,
    upstreamTag,
    date,
    git("tag", "--list", "v*-jover.*").split("\n"),
  );
  const pin = { ...current, version, upstreamTag, upstreamCommit };
  const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], {
    input: JSON.stringify(pin, null, 2) + "\n",
    encoding: "utf8",
  }).trim();
  git("read-tree", parent);
  git("update-index", "--add", "--cacheinfo", "100644," + blob + "," + pinPath);
  const sha = git("commit-tree", git("write-tree"), "-p", parent, "-m", "Prepare Jover " + version);
  git("merge-base", "--is-ancestor", "HEAD", sha);
  const workflows = git("diff", "--name-only", "HEAD", sha, "--", ".github/workflows") !== "";
  return { sha, version, linux: pin.buildLinux, workflows };
}

async function main() {
  const selected = JSON.parse(process.env.SELECTED);
  const result = await prepare(
    selected,
    process.env.MODE,
    process.env.EXPECTED,
    new Date().toISOString().slice(0, 10).replaceAll("-", ""),
  );
  if (result.skipped) return console.log("Already on this Nightly.");
  if (result.conflicts) {
    output("conflicts", JSON.stringify(result.conflicts));
    throw new Error("Merge conflict. No candidate was pushed.");
  }
  for (const [key, value] of Object.entries(result)) output(key, String(value));
}
if (require.main === module)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { nextVersion, prepare };
