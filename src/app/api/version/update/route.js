import { NextResponse } from "next/server";
import { killAppProcesses, spawnUpdaterAndExit } from "@/lib/appUpdater";
import { FORK_CONFIG } from "@/shared/constants/config";

export async function POST() {
  // Fork build: the updater installs upstream `9router`, overwriting this build.
  if (FORK_CONFIG.updatesDisabled) {
    return NextResponse.json(
      { success: false, message: "Updates are disabled in this fork build" },
      { status: 403 }
    );
  }
  if (process.env.NODE_ENV !== "production") {
    return NextResponse.json(
      { success: false, message: "Update is only available in production build (9router CLI)" },
      { status: 403 }
    );
  }

  try {
    // Kill sibling processes (cloudflared, MITM, stray next-server) to release file locks on Windows
    await killAppProcesses();
  } catch { /* best effort */ }

  // Schedule detached updater then exit current server process
  spawnUpdaterAndExit();

  return NextResponse.json({ success: true, message: "Updater started. This app will exit shortly." });
}
