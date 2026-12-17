/**
 * Environment-driven Supabase Bootstrap Seeder.
 * Initializes default tournament configuration and (optionally) a single
 * bootstrap ADMIN account from environment variables without storing any
 * credentials, player records, or controller data in source control.
 *
 * Required env vars:
 *   NEXT_PUBLIC_SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *
 * Optional initial admin bootstrap env vars:
 *   BOOTSTRAP_ADMIN_USERNAME
 *   BOOTSTRAP_ADMIN_PASSWORD (min 8 chars, hashed with bcryptjs cost=12)
 *   BOOTSTRAP_ADMIN_EMAIL
 */
import { createClient } from "@supabase/supabase-js";
import { createInitialLocalState } from "../src/lib/local-seed";

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey || url.includes("your-project-id")) {
    console.error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment."
    );
    process.exit(1);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const state = await createInitialLocalState();

  console.log("Upserting default tournament_config...");
  const { error: cfgErr } = await supabase
    .from("tournament_config")
    .upsert([state.config]);
  if (cfgErr) throw cfgErr;

  if (state.users.length > 0) {
    console.log("Upserting bootstrap admin user from environment variables...");
    const { error: userErr } = await supabase
      .from("users")
      .upsert(state.users, { onConflict: "username" });
    if (userErr) throw userErr;
  } else {
    console.log(
      "No BOOTSTRAP_ADMIN_USERNAME/BOOTSTRAP_ADMIN_PASSWORD provided; skipped admin user creation."
    );
  }

  console.log("Clean bootstrap completed successfully.");
}

main().catch((err) => {
  console.error("Bootstrap failed:", err);
  process.exit(1);
});
