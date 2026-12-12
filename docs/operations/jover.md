# Maintaining Penjor Code

Penjor Code is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). T3 Tools, Inc. has no affiliation with this fork and does not endorse it. Keep credentials, user data, logs, and backups out of the public repository and CI artifacts.

## Where data lives

Each machine owns its history. Mac clients access Linux projects and sessions over SSH. Never sync SQLite files between the two machines.

| Environment                                         | Default state directory             | Electron profile on macOS                             |
| --------------------------------------------------- | ----------------------------------- | ----------------------------------------------------- |
| Installed Nightly and Penjor Code apps on Mac       | `~/.t3/userdata`                    | `~/Library/Application Support/t3code-v2`             |
| Daily Linux service                                 | `~/.t3/userdata` on the remote host | None                                                  |
| Development in a regular clone or the main worktree | `~/.t3/dev`                         | `~/Library/Application Support/t3code-dev` by default |
| Development in a linked worktree                    | `<worktree>/.t3/userdata`           | Same development profile as the main worktree         |

**Penjor Code** has its own icon, bundle ID (`dev.jover.t3code`), and URL scheme (`t3code-jover`). You can install it alongside Nightly. Run only one daily client at a time. Both select the same Electron profile before acquiring the [single-instance lock](../../apps/desktop/src/app/DesktopClerk.ts). Leave the lock files in place. Never copy or symlink a live database.

## Switch between Mac clients

1. Compare the installed version with the [candidate's upstream baseline](../../.github/jover-release.json). Rehearse a round trip from Nightly to Penjor Code and back in a separate test account or temporary home. Verify projects, threads, preferences, pairing writes, and database integrity. A newer Nightly can introduce migrations that prevent a downgrade.
2. Save drafts and wait for local and remote jobs to finish. Quitting Nightly can stop an SSH service it launched. Quit the app completely and confirm the local server has stopped writing. Make an encrypted backup of both Mac data directories in the table, the app, and its checksums. Verify that you can restore it. Back up Linux separately before changing its service or data.
3. Install the Penjor Code DMG manually. Penjor Code opens Nightly's local data directly. Check the existing projects, conversations, preferences, and saved connections before starting new work. Data from older, isolated builds stays where it was.
4. macOS Keychain protects saved connections. Verify the requesting app before granting access. If connections disappear or the catalog cannot be decrypted or decoded, quit Penjor Code and check Nightly. Penjor Code [refuses to overwrite an unreadable catalog](../../apps/desktop/src/app/DesktopConnectionCatalogStore.ts). Verify macOS permissions separately.
5. To roll back, quit Penjor Code. Open Nightly directly only after confirming database compatibility. Otherwise, preserve any new work and restore the matching app and data snapshot together. Keep the last verified release and backup until its replacement passes acceptance testing.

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

When the development desktop app launches a remote SSH test, it uses `~/.t3-jover/lab/<version>` for a Penjor Code release, `~/.t3-jover/repro/<version>` for an official release, or `~/.t3-jover/dev` for a configured remote source entry point. Running the development command directly on Linux follows the directory rules above.

## Connect to the daily Linux service

The installed Mac app uses the remote user's existing `~/.t3` over SSH. Nightly and Penjor Code share the same environment ID, history, and daily service process for that user. The running server determines which features are available.

Open the saved SSH environment when possible. For a new connection, use the same host alias and user. Leave the version blank for daily use. After connecting, check the reported server version and confirm that the original projects and threads are visible.

| Service state              | Requested version | What the installed app does                                                                                                                                                                                                            |
| -------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Running                    | Blank             | Checks the owner, loopback address, running version, and protocol. Pairs with a matching installed CLI without downloading a package, changing the launcher, or taking over the process.                                               |
| Running                    | Exact version     | Connects only on a match. A mismatch leaves the process running.                                                                                                                                                                       |
| Stopped, existing database | Blank             | Identifies the last version from the SSH launch records and verifies the installed CLI. Stops for inspection if the package is missing, the version is ambiguous, records cannot be verified, or a background service is present.      |
| New environment            | Blank             | Uses the published Nightly pinned in the release record. Reuses a matching executable or cached package when possible. Otherwise, downloads and verifies the archive.                                                                  |
| Stopped                    | Exact version     | Opens the same data directory with the requested version. Back up before switching. For example, `0.1.16-nightly.20261212.6106` selects an official build. A Penjor Code download requires a published Linux archive for that version. |

Keep the original client connected while tasks run. Nightly can still stop a process it launched. Penjor Code closes its own tunnel on disconnect and leaves the daily service running, including a process it started. This does not provide automatic startup after a reboot or guarantee that the OS keeps the process alive.

A first download needs access to the corresponding GitHub Release, a compatible glibc, `tar`, `gzip`, `sha256sum`, and either `curl` or `wget`. Penjor Code publishes Linux packages for x64 only. SHA-256 detects download corruption. A compromised publisher could replace both the archive and its checksum.

## Keep the database and protocol compatible

- Preserve the upstream protocol and check capabilities before using an extension. Hide unavailable features on official servers and reject incompatible protocols.
- Leave upstream `Migrations/`, `Migrations.ts`, and `effect_sql_migrations` unchanged. Put extensions in [JoverMigrations](../../apps/server/src/persistence/JoverMigrations/index.ts). Number them independently from `001` and record them in `jover_migrations` after upstream migrations finish. An empty extension list creates no tables.
- Prefix extension tables and indexes with `jover_`. Keep upstream tables independent. Avoid triggers and foreign keys that would affect upstream writes. Official servers do not run Penjor Code migrations.
- On every upgrade, use a copy to test reads and writes in both builds, including a return to Nightly. Check both migration histories, existing conversations, and extension data.
- For rollback, first try switching only the client and keeping the running service. If the server must change, prefer the official build from the same baseline. Verify the matching snapshot before downgrading. The original launcher and update policy still govern an official server.

## Update Penjor Code

Use the [Penjor Code releases](https://github.com/JoverZhang/penjor-code/releases) for Apple silicon. For a first installation or an upgrade from `0.1.16-jover.20261212.5` or earlier, install the DMG manually in `/Applications`. Version `.5` verifies updates against the former repository name. Starting with `0.1.16-jover.20261212.6`, the app verifies packages from `JoverZhang/penjor-code`. The bundle ID and shared daily profiles are unchanged. The binaries are ad hoc signed and have no Developer ID notarization. Keep macOS security checks enabled.

1. Use a current GitHub CLI at `/opt/homebrew/bin/gh` and sign in to GitHub.com with the system credential store. Check access with `gh auth status`. The maintainer needs Actions write access on this fork to start builds. Never embed a token in the app or in a workflow input.
2. Choose **Penjor Code → Check for Updates**. The app checks for an already published Penjor Code package first. Otherwise it checks official Nightlies. Choose **Build update** to start the [release workflow](../../.github/workflows/jover-update.yml) for the displayed tag. A second click can show progress. If you close the app, check again after the run completes.
3. Choose **Download and verify**. The client verifies the ZIP's GitHub attestation against the release workflow on `refs/heads/jover` and checks the unpacked bundle ID, version, executable and code signature. Only an installed copy at `/Applications/Penjor Code.app` may replace itself.
4. Wait for local and remote work to finish and back up the data. Choose **Restart and install**. The installer waits for the app to exit and keeps the old bundle in its own `/Applications/.penjor-update-*/previous.app` directory. If macOS rejects the launch, the helper attempts to restore the old copy. A successful launch request alone cannot verify database compatibility. Follow the rollback procedure above if the app opens but fails to work.

## Release from the fork

Keep `origin` on `JoverZhang/penjor-code` and `upstream` on `pingdotgg/t3code`. The default branch is `jover`. Keep `main` for upstream code. The workflow runs on demand and has no timer. From a clean checkout, either choose **Run workflow** on [GitHub Actions](https://github.com/JoverZhang/penjor-code/actions/workflows/jover-update.yml) or run one of the following commands.

- `gh workflow run jover-update.yml --repo JoverZhang/penjor-code --ref jover -f mode=latest` follows the highest published official Nightly. It skips the build if the pin is current.
- `gh workflow run jover-update.yml --repo JoverZhang/penjor-code --ref jover -f mode=current` publishes changes to the fork while keeping the current Nightly. Each build receives a new `X.Y.Z-jover.YYYYMMDD.N` version.

[The selector](../../.github/scripts/jover-nightly.cjs) checks tags, commits, version order and release assets using the [upstream rules](../../.github/scripts/check-nightly-release.cjs). A moved tag or stale desktop selection stops the run. The workflow merges into a temporary candidate that descends from the original fork head. It keeps the merge and [version record](../../.github/jover-release.json) as separate commits. The [Linux checks](../../.github/workflows/jover.yml) and [upstream desktop packaging and launch check](../../.github/workflows/release-desktop.yml) run with read-only permissions.

With `buildLinux: false` the existing Linux service stays in use. Enable Linux x64 packaging only for server extensions. The publisher stages the optional Linux archive first, then Mac arm64 DMG and ZIP, `build.json` and `SHA256SUMS` in a draft. It checks asset digests, fast-forwards `jover` and creates the tag together before publishing. The client only offers published releases. Keep the last accepted package and a matching data backup privately.

To verify a downloaded ZIP independently, run the following in the download directory with only the selected archive present.

```sh
gh attestation verify Penjor-Code-*-arm64.zip --repo JoverZhang/penjor-code \
  --signer-workflow JoverZhang/penjor-code/.github/workflows/jover-update.yml \
  --source-ref refs/heads/jover --deny-self-hosted-runners
```

### Recover a failed run

- The desktop bundle and packaging commands each retry once. A failed stage creates or updates an [issue](https://github.com/JoverZhang/penjor-code/issues) for that Nightly and stage. The report contains the run URL, starting commit and conflicting paths when available. Issue handling is separate from the release workflow.
- On conflict, resolve the indicated tag against the latest `jover` in a separate checkout. Verify the selected commit, preserve the shared home and migration boundaries, run `vp run check:changed`, and review the diff. Push the resolution to `jover`, then run `latest` again. If a later Nightly has shipped, review the new selection first.
- If a release changes files under `.github/workflows`, GitHub may reject the built-in token. A maintainer can use a repository-scoped `JOVER_PUSH_TOKEN` with Contents and Workflows write access. Only the trusted push and publish steps select it when the candidate changes workflow files. Other releases use the short-lived workflow token. Keep Issues enabled.
- If the final publication request fails after the branch and tag advance, verify the draft against the immutable tag and asset digests before publishing it. Never move a released tag. A cancelled run can leave a `penjor-build/<run-id>` branch. Check its SHA and the run status before removing it.
- After a successful build, update a clean local checkout with `git pull --ff-only origin jover`. Save a Git bundle of `jover` and its official Nightly tag and verify it in an empty repository.

## Network access and privacy

On unmanaged machines, Penjor Code disables Connect, product telemetry, unattended updates, agent feedback, and provider update checks by default. The [built-in policy](../../apps/server/src/cloud/JoverConnect.ts) keeps the original Connect registration on disk but hides it from the running server. Connect sessions may expire and require authentication after rollback. An installed policy takes precedence. An administrator policy that disables Connect still unlinks the environment.

Running official Linux services keep their own policy. Newly launched SSH processes receive environment variables that disable telemetry and updates. GitHub downloads, model providers, sign-in flows, external tools, plugins, and custom log exporters can still use the network. Verify mobile pairing and persistent Linux service behavior separately once the network is ready.
