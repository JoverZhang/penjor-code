# Maintaining the Jover build

Jover maintains this unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code) for private use. T3 Tools, Inc. has no affiliation with this fork and does not endorse it. Keep the Mac app, credentials, user data, logs, and backups out of the public repository and CI artifacts.

## Where data lives

Each machine owns its history. Mac clients access Linux projects and sessions over SSH. Never sync SQLite files between the two machines.

| Environment                                         | Default state directory             | Electron profile on macOS                             |
| --------------------------------------------------- | ----------------------------------- | ----------------------------------------------------- |
| Installed Nightly and Jover apps on Mac             | `~/.t3/userdata`                    | `~/Library/Application Support/t3code-v2`             |
| Daily Linux service                                 | `~/.t3/userdata` on the remote host | None                                                  |
| Development in a regular clone or the main worktree | `~/.t3/dev`                         | `~/Library/Application Support/t3code-dev` by default |
| Development in a linked worktree                    | `<worktree>/.t3/userdata`           | Same development profile as the main worktree         |

**T3 Code (Jover)** has its own icon, bundle ID (`dev.jover.t3code`), and URL scheme (`t3code-jover`). You can install it alongside Nightly. Run only one daily client at a time. Both select the same Electron profile before acquiring the [single-instance lock](../../apps/desktop/src/app/DesktopClerk.ts). Leave the lock files in place. Never copy or symlink a live database.

## Switch between Mac clients

1. Compare the installed version with the [candidate's upstream baseline](../../.github/jover-release.json). Rehearse a round trip from Nightly to Jover and back in a separate test account or temporary home. Verify projects, threads, preferences, pairing writes, and database integrity. A newer Nightly can introduce migrations that prevent a downgrade.
2. Save drafts and wait for local and remote jobs to finish. Quitting Nightly can stop an SSH service it launched. Quit the app completely and confirm the local server has stopped writing. Make an encrypted backup of both Mac data directories in the table, the app, and its checksums. Verify that you can restore it. Back up Linux separately before changing its service or data.
3. Install the Jover DMG manually. Jover opens Nightly's local data directly. Check the existing projects, conversations, preferences, and saved connections before starting new work. Data from older, isolated builds stays where it was.
4. macOS Keychain protects saved connections. Verify the requesting app before granting access. If connections disappear or the catalog cannot be decrypted or decoded, quit Jover and check Nightly. Jover [refuses to overwrite an unreadable catalog](../../apps/desktop/src/app/DesktopConnectionCatalogStore.ts). Verify macOS permissions separately.
5. To roll back, quit Jover. Open Nightly directly only after confirming database compatibility. Otherwise, preserve any new work and restore the matching app and data snapshot together. Keep the last verified release and backup until its replacement passes acceptance testing.

## Develop on Linux and Mac

Follow the [upstream development guide](./00_development.md#running-dev-servers) and [development runner](../../scripts/dev-runner.ts). Use Linux for builds, tests, and development. Use a Mac for Electron, keyboard shortcuts, system permissions, and DMG verification. Check out the same commit on both machines and run `vp i` in each repository root. Install dependencies locally and keep each machine's development databases local.

Check for an inherited `T3CODE_HOME`. A linked worktree's `.t3` takes precedence over that variable. An explicit `--home-dir` takes precedence over both. **Never point a development server at the daily database.** On first start, a linked worktree can seed an empty database from a read-only snapshot of the daily database if the source is at most 500 MiB. The examples use `--no-seed` to skip that copy. Existing development data, project files, and provider credentials remain available to the same OS user.

### Run the server and web client on Linux

From the Linux checkout, check `baseDir` and `webPort` in the dry run. Use the actual port printed at startup if it changes.

```sh
env -u T3CODE_HOME vp run dev --dry-run
env -u T3CODE_HOME vp run dev --no-seed
```

On the Mac, forward the web port over SSH. Replace `linux-dev` with your SSH alias and both occurrences of `5733` with the reported port. Make sure the port is free on the Mac.

```sh
ssh -N -L 127.0.0.1:5733:127.0.0.1:5733 linux-dev
```

Open the full pairing URL from the Linux terminal in the Mac browser. Keep the URL private because it contains a credential. The upstream proxy serves HTTP and WebSocket traffic on the same origin, so only the web port needs forwarding. With Tailscale configured, you can also use `vp run dev --share`.

### Test the Mac desktop app

Run `env -u T3CODE_HOME vp run dev:desktop --no-seed` on the Mac. Stop the development servers when finished. Check each worktree's logs for its ports. Separate worktrees share the development Electron profile, so a second desktop instance may exit.

For frontend changes alone, run `vp run dev:web` on Linux and forward its port. In the Mac development app, choose **View → Use Custom Frontend…** and enter the root URL. Use only trusted code because the frontend inherits the current client's backend and permissions. Choose **View → Restore Bundled Frontend** to switch back. See [Custom frontends](../user/custom-frontends.md).

When the development desktop app launches a remote SSH test, it uses `~/.t3-jover/lab/<version>` for a Jover release, `~/.t3-jover/repro/<version>` for an official release, or `~/.t3-jover/dev` for a configured remote source entry point. Running the development command directly on Linux follows the directory rules above.

## Connect to the daily Linux service

The installed Mac app uses the remote user's existing `~/.t3` over SSH. Nightly and Jover share the same environment ID, history, and daily service process for that user. The running server determines which features are available.

Open the saved SSH environment when possible. For a new connection, use the same host alias and user. Leave the version blank for daily use. After connecting, check the reported server version and confirm that the original projects and threads are visible.

| Service state              | Requested version | What the installed app does                                                                                                                                                                                                       |
| -------------------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Running                    | Blank             | Checks the owner, loopback address, running version, and protocol. Pairs with a matching installed CLI without downloading a package, changing the launcher, or taking over the process.                                          |
| Running                    | Exact version     | Connects only on a match. A mismatch leaves the process running.                                                                                                                                                                  |
| Stopped, existing database | Blank             | Identifies the last version from the SSH launch records and verifies the installed CLI. Stops for inspection if the package is missing, the version is ambiguous, records cannot be verified, or a background service is present. |
| New environment            | Blank             | Uses the published Nightly pinned in the release record. Reuses a matching executable or cached package when possible. Otherwise, downloads and verifies the archive.                                                             |
| Stopped                    | Exact version     | Opens the same data directory with the requested version. Back up before switching. For example, `0.1.16-nightly.20261212.6106` selects an official build. A Jover download requires a published Linux archive for that version.  |

Keep the original client connected while tasks run. Nightly can still stop a process it launched. Jover closes its own tunnel on disconnect and leaves the daily service running, including a process it started. This does not provide automatic startup after a reboot or guarantee that the OS keeps the process alive.

A first download needs access to the corresponding GitHub Release, a compatible glibc, `tar`, `gzip`, `sha256sum`, and either `curl` or `wget`. Jover publishes Linux packages for x64 only. SHA-256 detects download corruption. A compromised publisher could replace both the archive and its checksum.

## Keep the database and protocol compatible

- Preserve the upstream protocol and check capabilities before using an extension. Hide unavailable features on official servers and reject incompatible protocols.
- Leave upstream `Migrations/`, `Migrations.ts`, and `effect_sql_migrations` unchanged. Put extensions in [JoverMigrations](../../apps/server/src/persistence/JoverMigrations/index.ts). Number them independently from `001` and record them in `jover_migrations` after upstream migrations finish. An empty extension list creates no tables.
- Prefix extension tables and indexes with `jover_`. Keep upstream tables independent. Avoid triggers and foreign keys that would affect upstream writes. Official servers do not run Jover migrations.
- On every upgrade, use a copy to test reads and writes in both builds, including a return to Nightly. Check both migration histories, existing conversations, and extension data.
- For rollback, first try switching only the client and keeping the running service. If the server must change, prefer the official build from the same baseline. Verify the matching snapshot before downgrading. The original launcher and update policy still govern an official server.

## Follow a published Nightly on request

Use `origin` for `JoverZhang/t3code` and `upstream` for `pingdotgg/t3code`. Keep fork changes on `jover` and reserve `main` for upstream code. Start an upgrade only when requested.

1. Run `node .github/scripts/jover-nightly.cjs`. This read-only check uses the [upstream selector](../../.github/scripts/check-nightly-release.cjs) to scan release pages for the highest published Nightly. It excludes drafts and previews, verifies the commit against the default branch, and checks for the Linux x64 archive, Mac arm64 DMG, and checksums. Investigate moved tags, version regressions, and decreasing run numbers before proceeding.
2. Save the last verified source and artifacts. Set `tag` and `sha` from the reported `upstreamTag` and `upstreamCommit`. Fetch only the selected tag with `git fetch --no-tags upstream "refs/tags/${tag}:refs/tags/${tag}"`. Confirm that `git rev-parse "${tag}^{}"` equals `sha`.
3. On a clean `jover` branch, run `git merge --no-ff "$tag"` and resolve conflicts. Keep fork commits separate. Review desktop identity, data paths, privacy settings, SSH behavior, protocol compatibility, and packaging.
4. Update the [release record](../../.github/jover-release.json) with the pinned tag, commit, and a unique `X.Y.Z-jover.YYYYMMDD.N` version. Increment the sequence for each new candidate. Never reuse a published version.
5. Run the checks below. Review the complete diff, including commit authors and added text, before pushing only `jover`. Keep private branches, unrelated tags, and local backups off the remote.

```sh
set -eu
node .github/scripts/jover-nightly.cjs --verify
tag=$(jq -er .upstreamTag .github/jover-release.json)
test "$(git rev-parse "$tag^{}")" = "$(jq -er .upstreamCommit .github/jover-release.json)"
git merge-base --is-ancestor "$tag" HEAD
git diff --check "$tag"...HEAD
git log --oneline --first-parent "$tag"..HEAD
git diff --stat "$tag"...HEAD
vp i --frozen-lockfile
vp run check:changed "$tag"
```

After review, publish the branch with `git push -u origin HEAD:refs/heads/jover`.

The [upstream release schedule](./03_release.md) checks every 30 minutes and requires new commits and at least six hours between scheduled releases. Upstream also supports manual releases from the default branch. This fork follows published releases on demand. Use the saved Git bundle and release record to rebuild a verified version locally.

## Build and verify a candidate

With `buildLinux` set to `false`, changes to the release record or workflow trigger Linux compatibility checks in Actions and skip Linux packaging. Enable Linux packaging only when the server needs Jover extensions. Build both artifacts from the same commit and version. Publish the Linux x64 archive, `build.json`, and `SHA256SUMS` first. Verify anonymous downloads and checksums before updating the Mac app.

Build the Mac DMG in a clean checkout after verifying the baseline and SSH behavior. The Mac build is for local use and has no Developer ID notarization.

```sh
set -eu
version=$(jq -er .version .github/jover-release.json)
test -z "$(git status --porcelain)"
out=$(mktemp -d)
export DEVELOPER_DIR=/Library/Developer/CommandLineTools
export SDKROOT="$DEVELOPER_DIR/SDKs/MacOSX.sdk"
export CSC_IDENTITY_AUTO_DISCOVERY=false T3CODE_DESKTOP_SIGNED=false
vp run dist:desktop:dmg:arm64 --build-version "$version" --output-dir "$out"
(cd "$out" && shasum -a 256 "T3-Code-$version-arm64.dmg" > "mac-$version.sha256")
```

Test startup, shortcuts, and system permissions with disposable data. Save a Git bundle containing only the `jover` branch and pinned upstream tag. Verify recovery in an empty repository and retain the checksum. Record the commit, upstream tag, Mac package hash, actual Linux version, and rollback results privately. Back up daily data separately.

## Network access and privacy

On unmanaged machines, Jover disables Connect, product telemetry, automatic updates, agent feedback, and provider update checks by default. The [built-in policy](../../apps/server/src/cloud/JoverConnect.ts) keeps the original Connect registration on disk but hides it from the running server. Connect sessions may expire and require authentication after rollback. An installed policy takes precedence. An administrator policy that disables Connect still unlinks the environment.

Running official Linux services keep their own policy. Newly launched SSH processes receive environment variables that disable telemetry and updates. GitHub downloads, model providers, sign-in flows, external tools, plugins, and custom log exporters can still use the network. Verify mobile pairing and persistent Linux service behavior separately once the network is ready.
