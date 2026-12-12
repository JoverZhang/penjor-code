import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { loadRepoEnv } from "../../scripts/lib/public-config.ts";
import appleAppSiteAssociation from "../web/public/.well-known/apple-app-site-association.json";
import assetLinks from "../web/public/.well-known/assetlinks.json";

// Keep config parsing independent of local env files and build credentials.
vi.mock("../../scripts/lib/public-config.ts", () => ({
  loadRepoEnv: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

async function loadConfig(variant: string | undefined, env: Record<string, string> = {}) {
  vi.resetModules();
  vi.stubEnv("APP_VARIANT", variant);
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.mocked(loadRepoEnv).mockReturnValue({ APP_VARIANT: variant, ...env });
  return (await import("./app.config.ts")).default;
}

const personalTeam = {
  T3CODE_IOS_PERSONAL_TEAM: "1",
  T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID: "net.example.privateclient",
};

it("keeps a Personal Team build independent of upstream signing and OTA settings", async () => {
  const config = await loadConfig("production", {
    ...personalTeam,
    T3CODE_MOBILE_UPDATES_ENABLED: "1",
  });
  expect(config.ios?.bundleIdentifier).toBe(personalTeam.T3CODE_IOS_PERSONAL_TEAM_BUNDLE_ID);
  expect(config.ios?.appleTeamId).toBeUndefined();
  expect(config.ios?.associatedDomains).toBeUndefined();
  expect(config.ios?.entitlements?.["keychain-access-groups"]).toBeUndefined();
  expect(config.updates).toEqual({ enabled: false });
  expect(config.owner).toBeUndefined();
  expect(config).not.toHaveProperty("extra.eas.projectId");
  expect(config.plugins).toContainEqual([
    "expo-notifications",
    expect.objectContaining({ enableRemoteNotifications: false }),
  ]);
});

it.each(["T3CODE_RELAY_URL", "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY", "EXPO_PUBLIC_OTLP_TRACES_TOKEN"])(
  "rejects inherited %s for direct pairing without disclosing the value",
  async (key) => {
    await expect(
      loadConfig("development", { ...personalTeam, [key]: "private-value" }),
    ).rejects.toThrow(
      /^Remove relay, Clerk and mobile trace credentials from the build environment and root env files\.$/,
    );
  },
);

it.each(["prod"])("rejects APP_VARIANT=%j before selecting production IDs", async (value) => {
  await expect(loadConfig(value)).rejects.toThrow(
    "APP_VARIANT must be development, preview, or production.",
  );
});

it.each([
  [undefined, "com.t3tools.t3code"],
  ["production", "com.t3tools.t3code"],
])("keeps the iOS and Android identifiers for APP_VARIANT=%j", async (value, identifier) => {
  const config = await loadConfig(value);
  expect(config.ios?.bundleIdentifier).toBe(identifier);
  expect(config.android?.package).toBe(identifier);
  // Copied thread links open this app only while app.t3.codes lists it.
  const host = new URL(DEFAULT_HOSTED_APP_URL).host;
  expect(config.ios?.associatedDomains).toContain(`applinks:${host}`);
  expect(appleAppSiteAssociation.applinks.details[0]?.appIDs).toContain(
    `${config.ios?.appleTeamId}.${identifier}`,
  );
  expect(config.android?.intentFilters?.[0]?.data).toEqual([
    { scheme: "https", host, pathPrefix: "/threads/" },
  ]);
  expect(assetLinks.map((link) => link.target.package_name)).toContain(identifier);
});
