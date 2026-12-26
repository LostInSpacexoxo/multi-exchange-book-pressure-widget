if (process.env.RUN_LIVE_TESTS !== "1") {
  console.error("Live public reads disabled. Set RUN_LIVE_TESTS=1 to opt in.");
  process.exit(1);
}
const { fetchBooks, computePressure } = await import("../dist/index.js");
const matrix = computePressure(await fetchBooks());
for (const row of matrix.rows) {
  if ("error" in row) {
    console.log(`${row.venue} FAIL ${row.error}`);
    process.exitCode = 1;
  } else {
    console.log(`${row.venue} PASS ${row.pair} mid ${row.mid}`);
  }
}
