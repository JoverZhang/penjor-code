import * as Effect from "effect/Effect";
import * as Migrator from "effect/sql/Migrator";

// Register Jover-only additions here as "001_FeatureName". Keep their tables
// and indexes under jover_ and never change upstream objects or migration IDs.
type Extensions = Parameters<typeof Migrator.fromRecord>[0];
const extensions: Extensions = {};
const migrate = Migrator.make({});

export const runJoverMigrations = Effect.fn("runJoverMigrations")(function* (
  entries: Extensions = extensions,
) {
  // A client-only build should leave a stock database byte-for-byte free of extension schema.
  if (Object.keys(entries).length === 0) return;
  yield* migrate({ table: "jover_migrations", loader: Migrator.fromRecord(entries) });
});
