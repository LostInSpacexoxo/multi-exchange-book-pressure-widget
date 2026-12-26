#!/usr/bin/env node
import { run } from "./commands.js";

process.stdout.on("error", (error) => {
  if (error.code === "EPIPE") process.exit(0);
  throw error;
});

run(process.argv.slice(2)).catch((error) => {
  console.error(
    error.code === "EADDRINUSE"
      ? "Port already in use."
      : "Command failed. Check options with --help.",
  );
  process.exitCode = 1;
});
