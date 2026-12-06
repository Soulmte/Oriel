#!/usr/bin/env node
/**
 * Measures the streaming search route: time to the first result batch and time
 * to the final `done` event. Run the API first (`npm run dev:api`), then:
 *
 *   node scripts/bench-search.mjs "D:\\some\\folder" alpha beta
 *
 * `BENCH_ROOT` is not used; pass the directory as the first argument. Set
 * `API_BASE` to point at a different service (default http://127.0.0.1:8787).
 */

const API_BASE = process.env.API_BASE || "http://127.0.0.1:8787";
/** Matches the app's streaming limit; override with BENCH_LIMIT for tests. */
const LIMIT = process.env.BENCH_LIMIT || "20000";
const SCOPE = process.env.BENCH_SCOPE || "folder";
const [root, ...extraQueries] = process.argv.slice(2);

if (!root) {
  console.error("Usage: node scripts/bench-search.mjs <directory> [query...]");
  process.exit(2);
}

const queries = extraQueries.length > 0 ? extraQueries : ["a", "index", "package"];

function streamUrl(query) {
  const params = new URLSearchParams({
    path: root,
    q: query,
    scope: SCOPE,
    showHidden: "false",
    limit: LIMIT,
  });
  return `${API_BASE}/api/fs/search/stream?${params}`;
}

async function runOnce(query, timeoutMs = 60000) {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let firstMs = null;
  let doneMs = null;
  let scanned = 0;
  let count = 0;
  let truncated = false;

  try {
    const response = await fetch(streamUrl(query), { signal: controller.signal });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    const handle = (block) => {
      let event = "message";
      let data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (!data) return;

      if (event === "matches" || event === "path-matches") {
        if (firstMs === null) firstMs = performance.now() - started;
        try {
          count += JSON.parse(data).entries?.length ?? 0;
        } catch {
          // Ignore a malformed batch.
        }
      } else if (event === "progress") {
        try {
          scanned = JSON.parse(data).scanned ?? scanned;
        } catch {
          // Ignore.
        }
      } else if (event === "done") {
        try {
          const payload = JSON.parse(data);
          scanned = payload.scanned ?? scanned;
          truncated = Boolean(payload.truncated);
        } catch {
          // Fall back to the measured time only.
        }
        doneMs = performance.now() - started;
      }
    };

    for (;;) {
      const { value, done } = await reader.read();
      if (value) {
        buffer += decoder.decode(value, { stream: true });
        let index;
        while ((index = buffer.indexOf("\n\n")) >= 0) {
          handle(buffer.slice(0, index));
          buffer = buffer.slice(index + 2);
        }
      }
      if (done || doneMs !== null) break;
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
  }

  return {
    query,
    firstMs,
    doneMs,
    scanned,
    count,
    truncated,
  };
}

const median = (values) => {
  const sorted = [...values].filter((value) => value !== null).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
};

console.log(`root: ${root}`);
console.log(`api:  ${API_BASE}`);
console.log(`scope: ${SCOPE}`);
console.log("");

for (const query of queries) {
  // The first run is often cold; report it separately from the warm median.
  const runs = [];
  for (let index = 0; index < 4; index += 1) {
    runs.push(await runOnce(query));
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const warm = runs.slice(1);
  console.log(
    [
      JSON.stringify(query),
      `first cold ${runs[0].firstMs?.toFixed(1) ?? "-"} ms`,
      `first warm ${median(warm.map((run) => run.firstMs))?.toFixed(1) ?? "-"} ms`,
      `done ${median(runs.map((run) => run.doneMs))?.toFixed(1) ?? "-"} ms`,
      `scanned ${runs[0].scanned}`,
      `hits ${runs[0].count}`,
      runs[0].truncated ? "truncated" : "complete",
    ].join(" · "),
  );
}
