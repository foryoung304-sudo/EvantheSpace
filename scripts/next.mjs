// Keep the design preview local and opt out before loading Next's CLI.
process.env.NEXT_TELEMETRY_DISABLED = "1";
if (["dev", "start"].includes(process.argv[2])) {
  process.argv.push("--hostname", "127.0.0.1");
}
await import("next/dist/bin/next");
