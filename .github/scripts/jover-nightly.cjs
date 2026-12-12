// Read-only bootstrap before dependencies are installed. Reuse the same selector as
// the upstream stable release workflow, including pagination and numeric ordering.
const { execFileSync } = require("node:child_process");
const {
  assertCommitOnDefaultBranch,
  assertNightlyOrder,
  resolveLatestNightlyCommit,
} = require("./check-nightly-release.cjs");
const pin = require("../jover-release.json");

const context = {
  repo: { owner: "pingdotgg", repo: "t3code" },
  payload: { repository: { default_branch: "main" } },
};
const root = "repos/pingdotgg/t3code";
const core = { info: (message) => console.error(message) };

function api(path, input) {
  const args = input ? ["--input", "-"] : [];
  return JSON.parse(
    execFileSync("gh", ["api", path, ...args], {
      encoding: "utf8",
      input: input && JSON.stringify(input),
      maxBuffer: 16 * 1024 * 1024,
    }),
  );
}

const github = {
  graphql(query, variables) {
    const result = api("graphql", { query, variables });
    if (result.errors?.length) throw new Error("Incomplete GitHub release list.");
    return result.data;
  },
  rest: {
    repos: {
      getCommit: ({ ref }) => ({ data: api(`${root}/commits/${encodeURIComponent(ref)}`) }),
      compareCommitsWithBasehead: ({ basehead }) => ({
        data: api(`${root}/compare/${basehead}?per_page=1`),
      }),
    },
  },
};

function checkAssets(tag, release) {
  if (
    !/^v\d+\.\d+\.\d+-nightly\.\d{8}\.\d+$/.test(tag) ||
    release.tag_name !== tag ||
    release.draft ||
    !release.prerelease ||
    !release.published_at
  ) {
    throw new Error(`Expected a published Nightly prerelease for ${tag}.`);
  }
  const version = tag.slice(1);
  const files = new Set(
    release.assets.filter((a) => a.state === "uploaded" && a.size > 0).map((a) => a.name),
  );
  for (const file of [
    "SHA256SUMS",
    `T3-Code-${version}-arm64.dmg`,
    `t3-${version}-linux-arm64.tar.gz`,
    `t3-${version}-linux-x64.tar.gz`,
  ]) {
    if (!files.has(file)) throw new Error(`Missing ${file} in ${tag}.`);
  }
}

async function checkAdvance(current, tag, sha) {
  if (tag === current.upstreamTag && sha !== current.upstreamCommit) {
    throw new Error(`The pinned tag ${tag} moved. Inspect it before updating.`);
  }
  // The published floor here is the last accepted pin, even if GitHub removes it.
  await assertNightlyOrder({
    context,
    tag,
    github: {
      graphql: () => ({
        repository: {
          releases: {
            nodes: [{ tagName: current.upstreamTag, isDraft: false, publishedAt: true }],
            pageInfo: { hasNextPage: false },
          },
        },
      }),
    },
  });
}

async function main(args) {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--verify")) {
    throw new Error("Usage: node .github/scripts/jover-nightly.cjs [--verify]");
  }
  const { tag, sha } = args.length
    ? { tag: pin.upstreamTag, sha: github.rest.repos.getCommit({ ref: pin.upstreamTag }).data.sha }
    : await resolveLatestNightlyCommit({ github, context, core });
  await checkAdvance(pin, tag, sha);
  const release = api(`${root}/releases/tags/${encodeURIComponent(tag)}`);
  checkAssets(tag, release);
  await assertCommitOnDefaultBranch({ github, context, sha });
  console.log(
    JSON.stringify(
      { upstreamTag: tag, upstreamCommit: sha, publishedAt: release.published_at },
      null,
      2,
    ),
  );
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { checkAssets, checkAdvance };
