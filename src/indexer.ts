/**
 * Core indexer loop.
 *
 * For each configured contract:
 * 1. Read the last indexed ledger from the database
 * 2. Fetch new events from the Soroban RPC
 * 3. Store them in SQLite
 * 4. Update the last indexed ledger
 *
 * Runs on a configurable polling interval.
 */

import { config } from "./config.js";
import { fetchEvents, getLatestLedger } from "./stellar.js";
import { getLastLedger, setLastLedger, saveEvents } from "./db.js";

let isRunning = false;

/**
 * Index one contract — fetch and store new events since last run.
 */
async function indexContract(contractId: string): Promise<void> {
  const lastLedger = getLastLedger(contractId);

  // Determine starting ledger
  let startLedger = lastLedger > 0 ? lastLedger + 1 : config.START_LEDGER;

  // If START_LEDGER is 0, start from current ledger - 1000 (safe lookback)
  if (startLedger === 0) {
    const latest = await getLatestLedger();
    startLedger = Math.max(1, latest - 1000);
  }

  const latestLedger = await getLatestLedger();

  if (startLedger > latestLedger) {
    // Already up to date
    return;
  }

  console.log(
    `📦 [${contractId.slice(0, 8)}...] Indexing ledgers ${startLedger} → ${latestLedger}`
  );

  const events = await fetchEvents(contractId, startLedger);

  if (events.length > 0) {
    saveEvents(events);
    console.log(`✅ [${contractId.slice(0, 8)}...] Stored ${events.length} event(s)`);
  }

  setLastLedger(contractId, latestLedger);
}

/**
 * Run one full indexing cycle across all configured contracts.
 */
async function runCycle(): Promise<void> {
  if (isRunning) {
    console.log("⚠️  Previous cycle still running — skipping");
    return;
  }

  isRunning = true;

  try {
    for (const contractId of config.contractIds) {
      await indexContract(contractId);
    }
  } catch (err) {
    console.error(
      "❌ Indexer error:",
      err instanceof Error ? err.message : String(err)
    );
  } finally {
    isRunning = false;
  }
}

/**
 * Start the indexer polling loop.
 */
export function startIndexer(): void {
  console.log(`🚀 Indexer started — polling every ${config.POLL_INTERVAL_MS}ms`);
  console.log(`📋 Watching contracts: ${config.contractIds.join(", ")}`);

  // Run immediately, then on interval
  runCycle();
  setInterval(runCycle, config.POLL_INTERVAL_MS);
}
