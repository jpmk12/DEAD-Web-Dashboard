// Runs once when the server process starts (Next.js instrumentation hook).
// Starts the daily snapshot's in-process timer — one of three wakes for the
// automatic send (lib/snapshotScheduler.ts). Node runtime only: the env check
// must wrap the import directly so the edge bundle drops it.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startSnapshotTimer } = await import("./lib/snapshotScheduler");
    startSnapshotTimer();
  }
}
