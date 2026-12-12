import { JOVER_POLICY } from "@t3tools/shared/managedPolicyFile";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { msg } from "gt-i18n";

import pin from "../../../../.github/jover-release.json" with { type: "json" };
import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopManagedPolicy from "../app/DesktopManagedPolicy.ts";
import * as ElectronDialog from "../electron/ElectronDialog.ts";
import * as ElectronShell from "../electron/ElectronShell.ts";
import { m } from "../i18n/messages.ts";
import * as Update from "./PenjorUpdate.ts";

class PenjorUpdateError extends Schema.TaggedError<PenjorUpdateError>()("PenjorUpdateError", {}) {}

// Do not forward subprocess output or credential errors to a renderer or telemetry.
const attempt = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: () => new PenjorUpdateError({}) });

// Only a native click may dispatch a build or replace the local app.
export const makePenjorCheck = Effect.fn("desktop.penjor.makeCheck")(function* (version: string) {
  const policy = yield* Effect.serviceOption(DesktopManagedPolicy.DesktopManagedPolicy);
  if (Option.isNone(policy) || (yield* DesktopConfig.DesktopConfig).disableAutoUpdate) return;
  const managed = yield* policy.value.read.pipe(Effect.catch(() => Effect.undefined));
  if (managed !== JOVER_POLICY) return;

  let busy = false;
  const check = Effect.gen(function* () {
    const dialog = yield* ElectronDialog.ElectronDialog;
    const shell = yield* ElectronShell.ElectronShell;
    const ask = (message: string, detail: string, action: string) =>
      dialog
        .showMessageBox({
          type: "info",
          title: "Penjor Code",
          message,
          detail,
          buttons: [action, m(msg("Later"))],
          defaultId: 1,
          cancelId: 1,
        })
        .pipe(Effect.map(({ response }) => response === 0));
    const info = (message: string) =>
      dialog.showMessageBox({
        type: "info",
        title: "Penjor Code",
        message,
        buttons: [m(msg("OK"))],
      });
    if (busy) {
      if (
        yield* ask(
          m(msg("An update check is already in progress.")),
          version,
          m(msg("View builds")),
        )
      )
        yield* shell.openExternal(Update.runsUrl);
      return false;
    }
    busy = true;
    let failure = m(msg("Check your GitHub CLI login and network connection."));
    return yield* Effect.gen(function* () {
      let target = yield* attempt(() => Update.findPackage(version));
      if (!target) {
        const nightly = yield* attempt(() => Update.findNightly(pin.upstreamTag));
        if (!nightly) {
          yield* info(m(msg`Penjor Code ${{ version }} is up to date.`));
          return false;
        }
        if (
          !(yield* ask(
            m(msg`Build Penjor Code from ${{ nightly }}?`),
            m(
              msg`Your current build uses ${{ tag: pin.upstreamTag }}. GitHub Actions will test the update and publish it if all checks pass.`,
            ),
            m(msg("Build update")),
          ))
        )
          return false;
        failure = m(msg("Check the workflow and open issues on GitHub."));
        const id = yield* attempt(() => Update.startBuild(nightly));
        if (
          yield* ask(
            m(msg("GitHub Actions is building your update.")),
            m(msg("You can keep working. You will be asked before the app restarts.")),
            m(msg("View builds")),
          )
        )
          yield* shell.openExternal(Update.runsUrl);
        yield* attempt(() => Update.waitForBuild(id));
        target = yield* attempt(() => Update.findPackage(version));
        if (!target) {
          yield* info(m(msg("No new package was published. Check again later.")));
          return false;
        }
      }
      const tag = target;
      if (
        !(yield* ask(
          m(msg`Penjor Code ${{ tag }} is available.`),
          m(msg`You are running Penjor Code ${{ version }}.`),
          m(msg("Download and verify")),
        ))
      )
        return false;
      failure = m(
        msg(
          "Use the installed copy in Applications. Check write access and the release verification results.",
        ),
      );
      const dir = yield* attempt(() => Update.stagePackage(tag, process.execPath));
      if (
        !(yield* ask(
          m(msg("Update ready")),
          m(msg("Save your work and wait for local and SSH tasks to finish before restarting.")),
          m(msg("Restart and install")),
        ))
      ) {
        yield* attempt(() => Update.discard(dir));
        return false;
      }
      yield* attempt(() => Update.installOnQuit(dir));
      return true;
    }).pipe(
      Effect.catch(() =>
        Effect.gen(function* () {
          if (
            yield* ask(
              m(msg("Penjor Code could not complete the update.")),
              failure,
              m(msg("View issues")),
            )
          )
            yield* shell.openExternal(Update.issuesUrl);
          return false;
        }),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          busy = false;
        }),
      ),
    );
  });
  return check;
});
