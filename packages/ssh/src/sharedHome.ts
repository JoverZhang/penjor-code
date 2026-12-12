import * as Schema from "effect/Schema";
import { SshPinnedVersion } from "@t3tools/contracts";

import { shellSingleQuote } from "./command.ts";

export const SharedServer = Schema.Struct({
  pid: Schema.Int,
  port: Schema.Int,
  host: Schema.Literals(["127.0.0.1", "::1"]),
  version: SshPinnedVersion,
});
export type SharedServer = typeof SharedServer.Type;
export const SharedHome = Schema.Union([
  SharedServer,
  Schema.Struct({ previousVersion: Schema.NullOr(SshPinnedVersion) }),
]);

// Run before writing any launch state or resolving a release. Use the CLI that owns
// the runtime, including for pairing: a newer CLI must not migrate a live database.
const inspect = String.raw`set -eu
export T3CODE_HOME="$HOME/.t3" DO_NOT_TRACK=1 T3CODE_TELEMETRY_ENABLED=false T3CODE_DISABLE_AUTO_UPDATE=true
unset T3_SERVICE_LAUNCHER_CONTEXT T3_BOOT_SERVICE_UNIT T3CODE_DEV_MANAGED_POLICY_PATH
record="$T3CODE_HOME/userdata/server-runtime.json"
fail() { printf '%s\n' "$1" >&2; exit 1; }
valid_version() {
  case "$1" in *[!a-z0-9.-]*|'') return 1 ;; esac
  printf '%s\n' "$1" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+-(nightly|jover)\.[0-9]{8}\.[0-9]+$'
}
find_cli() {
  valid_version "$1" || fail 'Cannot verify the remote t3 version. No service was changed.'
  cli="$T3CODE_HOME/runtime/versions/$1/t3"
  digest="$T3CODE_HOME/runtime/versions/$1/.executable-sha256"
  if [ -e "$digest" ]; then
    [ -s "$digest" ] && [ "$(sha256sum < "$cli")" = "$(cat "$digest")" ] ||
      fail 'The cached t3 executable failed its checksum. No service was changed.'
  fi
  if [ ! -x "$cli" ]; then cli="$(command -v t3 2>/dev/null || true)"; fi
  [ -x "$cli" ] && [ "$("$cli" --version 2>/dev/null)" = "t3 v$1" ] ||
    fail "The installed t3 does not match $1. Restore that version or start it on the remote host."
}
read_server() {
  version="$(sed -n 's/.*"serverVersion"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$record")"
  find_cli "$version"
  runtime="$("$cli" __ssh-helper runtime-port "$record")" ||
    fail 'Cannot verify the remote t3 process. Check its runtime record and retry.'
  set -- $runtime
  [ "$#" = 3 ] && pid_ours "$1" || fail 'Cannot verify the remote t3 owner.'
  case "$2" in ''|*[!0-9]*) fail 'Invalid remote t3 port.' ;; esac
  case "$3" in 127.0.0.1|::1) ;; *) fail 'Invalid remote t3 host.' ;; esac
  pid="$1"; port="$2"; host="$3"
}
`;

// A fresh installation can use the published baseline. On an existing home,
// don't infer the last version from the newest file in a cache or from PATH.
export const sharedHomeProbe = (pidCheck: string, pinned: boolean) =>
  pidCheck +
  "\n" +
  inspect +
  String.raw`
if [ -e "$record" ]; then
  read_server
  printf '{"pid":%s,"port":%s,"host":"%s","version":"%s"}\n' "$pid" "$port" "$host" "$version"
  exit 0
fi
if [ -e "$T3CODE_HOME/runtime/service-state.json" ]; then
  fail 'The background service is stopped or updating. Start it on the host, then reconnect.'
fi
if [ "` +
  (pinned ? "1" : "0") +
  String.raw`" = 0 ] &&
   { [ -e "$T3CODE_HOME/userdata/statev2.sqlite" ] || [ -e "$T3CODE_HOME/userdata/state.sqlite" ]; }; then
  versions="$(
    for launch in "$T3CODE_HOME"/ssh-launch/*/run-t3.sh; do
      [ -f "$launch" ] || continue
      sed -n "s/^T3_ARCHIVE_VERSION='\([^']*\)'$/\1/p" "$launch"
    done | sort -u
  )"
  valid_version "$versions" ||
    fail 'The existing database has no unambiguous t3 version. Start its original server or pin the verified version.'
  find_cli "$versions"
  printf '{"previousVersion":"%s"}\n' "$versions"
else
  printf '{"previousVersion":null}\n'
fi
`;

export const sharedHomePairing = (pidCheck: string, server: SharedServer) =>
  pidCheck +
  "\n" +
  inspect +
  String.raw`
read_server
if [ "$pid $port $host $version" != ` +
  shellSingleQuote([server.pid, server.port, server.host, server.version].join(" ")) +
  String.raw` ]; then
  fail 'The shared t3 server changed before pairing. Reconnect to verify it.'
fi
exec "$cli" auth pairing create --base-dir "$T3CODE_HOME" --json
`;
