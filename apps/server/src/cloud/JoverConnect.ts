import { JOVER_POLICY } from "@t3tools/shared/managedPolicyFile";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import { CLOUD_CLI_DESIRED_LINK_SECRET } from "./CliState.ts";
import {
  CLOUD_ENDPOINT_CONFIRMED_ORIGIN,
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_HOST_REQUEST_SECRET,
  CLOUD_LINK_REVOKED,
  CLOUD_LINKED_USER_ID,
  CLOUD_MINT_PUBLIC_KEY,
  HOLD_WEBHOOKS_WHILE_OFFLINE_SECRET,
  PUBLISH_AGENT_ACTIVITY_SECRET,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_ISSUER_SECRET,
  RELAY_URL_SECRET,
} from "./config.ts";

// CloudLink removes these on policy startup. Relay publishers also read them directly.
// Keep the shared environment signing keys and local pairing credentials available.
const registration = new Set([
  CLOUD_CLI_DESIRED_LINK_SECRET,
  CLOUD_ENDPOINT_CONFIRMED_ORIGIN,
  CLOUD_ENDPOINT_RUNTIME_CONFIG,
  CLOUD_HOST_REQUEST_SECRET,
  CLOUD_LINK_REVOKED,
  CLOUD_LINKED_USER_ID,
  CLOUD_MINT_PUBLIC_KEY,
  HOLD_WEBHOOKS_WHILE_OFFLINE_SECRET,
  PUBLISH_AGENT_ACTIVITY_SECRET,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_ISSUER_SECRET,
  RELAY_URL_SECRET,
]);

export const layer = Layer.effect(
  ServerSecretStore.ServerSecretStore,
  Effect.gen(function* () {
    const store = yield* ServerSecretStore.ServerSecretStore;
    const policy = yield* ManagedPolicy.ManagedPolicy;
    if (policy.path !== JOVER_POLICY.source) return store;

    const disabled = Effect.fail(
      new ServerSecretStore.SecretStoreSecureError({
        resource: "T3 Connect registration",
        cause: "T3 Connect is disabled in this build.",
      }),
    );
    return ServerSecretStore.ServerSecretStore.of({
      ...store,
      get: Effect.fn("JoverConnect.get")((name: string) =>
        registration.has(name) ? Effect.succeedNone : store.get(name),
      ),
      remove: Effect.fn("JoverConnect.remove")((name: string) =>
        registration.has(name) ? Effect.void : store.remove(name),
      ),
      set: Effect.fn("JoverConnect.set")((name: string, value: Uint8Array) =>
        registration.has(name) ? disabled : store.set(name, value),
      ),
      create: Effect.fn("JoverConnect.create")((name: string, value: Uint8Array) =>
        registration.has(name) ? disabled : store.create(name, value),
      ),
      getOrCreateRandom: Effect.fn("JoverConnect.getOrCreateRandom")((name: string, size: number) =>
        registration.has(name) ? disabled : store.getOrCreateRandom(name, size),
      ),
    });
  }),
);
