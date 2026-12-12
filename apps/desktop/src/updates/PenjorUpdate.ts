// oxlint-disable effecttsgo/node-builtin-import -- Native Mac installer needs an independent process that survives Electron shutdown.
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

const repository = "JoverZhang/penjor-code";
const workflow = "jover-update.yml";
const app = "Penjor Code.app";
const installed = "/Applications/" + app;
const gh = "/opt/homebrew/bin/gh";
const exec = NodeUtil.promisify(NodeChildProcess.execFile);

export const runsUrl = "https://github.com/" + repository + "/actions/workflows/" + workflow;
export const issuesUrl = "https://github.com/" + repository + "/issues?q=is%3Aopen+%5BPenjor%5D";

const versions = {
  jover: /^v(\d+)\.(\d+)\.(\d+)-jover\.(\d{8})\.(\d+)$/,
  nightly: /^v(\d+)\.(\d+)\.(\d+)-nightly\.(\d{8})\.(\d+)$/,
};

// A retry can publish an old build last. Order every page numerically, including the run number.
export function newerTag(channel: keyof typeof versions, current: string, tags: readonly string[]) {
  const numbers = (tag: string) => versions[channel].exec(tag)?.slice(1).map(Number);
  const initial = numbers(current);
  if (!initial) throw new Error("Invalid local version");
  let greatest = initial;
  let offered: string | undefined;
  for (const tag of tags) {
    const v = numbers(tag);
    if (!v || !v.every(Number.isSafeInteger)) continue;
    const diff = v.findIndex((n, i) => n !== greatest[i]);
    if (diff !== -1 && v[diff]! > greatest[diff]!) {
      greatest = v;
      offered = tag;
    }
  }
  if (channel === "nightly" && greatest[4]! < initial[4]!) throw new Error("Nightly run regressed");
  return offered;
}

async function github(args: string[], timeout = 90000) {
  // Use the local CLI credential store. No token, arbitrary path or URL crosses the renderer bridge.
  const { stdout } = await exec(gh, args, {
    cwd: "/",
    timeout,
    maxBuffer: 4 * 1024 * 1024,
    env: {
      HOME: process.env.HOME,
      PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
      GH_HOST: "github.com",
      GH_PROMPT_DISABLED: "1",
      GH_NO_UPDATE_NOTIFIER: "1",
    },
  });
  return stdout.trim();
}

export async function findPackage(version: string) {
  const tags = await github([
    "api",
    "--paginate",
    "repos/" + repository + "/releases?per_page=100",
    "--jq",
    ".[] | select(.published_at and (.draft|not)) | .tag_name",
  ]);
  return newerTag("jover", "v" + version, tags.split("\n"));
}

export async function findNightly(pin: string) {
  const tags = await github([
    "api",
    "graphql",
    "--paginate",
    "-f",
    'query=query($endCursor:String){repository(owner:"pingdotgg",name:"t3code"){releases(first:100,after:$endCursor){nodes{tagName isDraft publishedAt isPrerelease} pageInfo{hasNextPage endCursor}}}}',
    "--jq",
    ".data.repository.releases.nodes[] | select(.publishedAt and .isPrerelease and (.isDraft|not)) | .tagName",
  ]);
  return newerTag("nightly", pin, tags.split("\n"));
}

export async function startBuild(tag: string) {
  if (!versions.nightly.test(tag)) throw new Error("Invalid target");
  const id = await github([
    "api",
    "--method",
    "POST",
    "repos/" + repository + "/actions/workflows/" + workflow + "/dispatches",
    "-H",
    "X-GitHub-Api-Version: 2026-03-10",
    "-f",
    "ref=jover",
    "-f",
    "inputs[mode]=latest",
    "-f",
    "inputs[expected]=" + tag,
    "--jq",
    ".workflow_run_id",
  ]);
  if (!/^\d+$/.test(id)) throw new Error("Missing workflow ID");
  return id;
}

export async function waitForBuild(id: string) {
  if (!/^\d+$/.test(id)) throw new Error("Invalid workflow ID");
  await github(
    ["run", "watch", id, "--repo", repository, "--interval", "20", "--compact", "--exit-status"],
    75 * 60000,
  );
}

export function archiveName(tag: string) {
  if (!versions.jover.test(tag)) throw new Error("Invalid release");
  return "Penjor-Code-" + tag.slice(1) + "-arm64.zip";
}

// Staging and the live app share a volume. Never operate on an upstream app,
// a translocated copy, a link or a different installation. Keep one rollback copy.
export async function stagePackage(tag: string, executable: string) {
  const name = archiveName(tag);
  if (
    (await NodeFSP.realpath(executable)) !== NodePath.join(installed, "Contents/MacOS/Penjor Code")
  ) {
    throw new Error("Expected the installed copy");
  }
  const dir = await NodeFSP.mkdtemp("/Applications/.penjor-update-");
  const archive = NodePath.join(dir, name);
  const bundle = NodePath.join(dir, app);
  try {
    await github(
      ["release", "download", tag, "--repo", repository, "--pattern", name, "--dir", dir],
      600000,
    );
    await github(
      [
        "attestation",
        "verify",
        archive,
        "--repo",
        repository,
        "--signer-workflow",
        repository + "/.github/workflows/" + workflow,
        "--source-ref",
        "refs/heads/jover",
        "--deny-self-hosted-runners",
      ],
      120000,
    );
    await exec("/usr/bin/ditto", ["-x", "-k", archive, dir]);
    await NodeFSP.unlink(archive);
    if ((await NodeFSP.realpath(bundle)) !== bundle) throw new Error("Invalid bundle");
    const read = async (key: string) =>
      (
        await exec("/usr/libexec/PlistBuddy", [
          "-c",
          "Print :" + key,
          NodePath.join(bundle, "Contents/Info.plist"),
        ])
      ).stdout.trim();
    if (
      (await read("CFBundleIdentifier")) !== "dev.jover.t3code" ||
      (await read("CFBundleShortVersionString")) !== tag.slice(1) ||
      (await read("CFBundleExecutable")) !== "Penjor Code"
    )
      throw new Error("Wrong application");
    await exec("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle]);
    return dir;
  } catch (error) {
    await discard(dir);
    throw error;
  }
}

export async function discard(dir: string) {
  if (!/^\/Applications\/\.penjor-update-[a-zA-Z0-9]{6}$/.test(dir))
    throw new Error("Invalid staging location");
  await NodeFSP.rm(dir, { recursive: true, force: true });
}

// A cancelled quit must leave the old copy untouched. All paths are positional parameters.
const swap = `set -eu
for ((i=0; i<180; i++)); do
  if ! kill -0 "$1" 2>/dev/null; then
    test ! -L "$2" && test -d "$2" || exit 1
    test ! -e "$4/previous.app" || exit 1
    /usr/bin/codesign --verify --deep --strict "$3"
    /bin/mv "$2" "$4/previous.app"
    if /bin/mv "$3" "$2" && /usr/bin/open "$2"; then exit 0; fi
    if test -d "$2"; then /bin/mv "$2" "$4/failed.app"; fi
    /bin/mv "$4/previous.app" "$2"
    /usr/bin/open "$2"
    exit 1
  fi
  /bin/sleep 1
done`;

export function installOnQuit(dir: string) {
  return new Promise<void>((resolve, reject) => {
    const child = NodeChildProcess.spawn(
      "/bin/bash",
      ["-p", "-c", swap, "penjor", String(process.pid), installed, NodePath.join(dir, app), dir],
      { detached: true, stdio: "ignore", cwd: "/" },
    );
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}
