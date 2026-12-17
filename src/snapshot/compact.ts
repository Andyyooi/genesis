import { copyFile, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { createReadStream, createWriteStream, statSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import Database from "better-sqlite3";
import { RUNTIME_SNAPSHOT_MAX_BYTES } from "@/db/snapshot-file";

const MAX_COMPRESSED_BYTES = 95 * 1024 * 1024;
const LOG_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

// Stock pages, lists and watches use the latest id; holdings also compare the
// last two publications using the latest id at or before each publication.
export const RETAINED_FAIR_VALUE_IDS = `
  SELECT MAX(id) FROM fair_value_runs GROUP BY instrument_id
  UNION
  SELECT MAX(f.id)
  FROM (SELECT id, as_of FROM market_scan_runs ORDER BY id DESC LIMIT 2) publication
  JOIN fair_value_runs f ON f.calculated_at <= publication.as_of
  GROUP BY publication.id, f.instrument_id
`;

function pruneSnapshotLogs(sqlite: Database.Database) {
  const cutoff = new Date(Date.now() - LOG_RETENTION_MS).toISOString();
  const hasTable = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?");
  let changes = 0;

  if (hasTable.get("refresh_runs")) {
    // Keep the latest dataset readings, last-success provenance, per-stock status,
    // and every stage of the latest run with prices.
    changes += sqlite.prepare(`
      WITH refresh_metadata AS (
        SELECT id, dataset, CASE WHEN json_valid(metadata_json) THEN metadata_json END AS metadata
        FROM refresh_runs
      ), retained AS (
        SELECT MAX(id) FROM refresh_runs GROUP BY dataset, source
        UNION
        SELECT MAX(id) FROM refresh_runs
        WHERE last_successful_at <> '' GROUP BY dataset, source
        UNION
        SELECT MAX(id) FROM refresh_metadata
        WHERE json_extract(metadata, '$.kind') = 'refresh-and-research'
          AND json_type(metadata, '$.ticker') = 'text'
        GROUP BY dataset, json_extract(metadata, '$.ticker')
        UNION
        SELECT id FROM refresh_runs WHERE run_id = (
          SELECT run_id FROM refresh_runs WHERE dataset = 'prices' ORDER BY id DESC LIMIT 1
        )
      )
      DELETE FROM refresh_runs
      WHERE julianday(completed_at) < julianday(?) AND id NOT IN (SELECT * FROM retained)
    `).run(cutoff).changes;
  }
  if (hasTable.get("ingest_reports")) {
    changes += sqlite.prepare(`
      DELETE FROM ingest_reports
      WHERE julianday(finished_at) < julianday(?)
        AND id NOT IN (SELECT MAX(id) FROM ingest_reports GROUP BY kind)
    `).run(cutoff).changes;
  }
  if (hasTable.get("ingest_failures")) {
    changes += sqlite.prepare("DELETE FROM ingest_failures WHERE julianday(created_at) < julianday(?)")
      .run(cutoff).changes;
  }
  return changes;
}

// Keep the score timeline, the latest full result per stock, and the evidence
// used by Top Picks for the current market publication.
export function compactSnapshot(imagePath: string) {
  const sqlite = new Database(imagePath, { fileMustExist: true });
  try {
    const changes = sqlite.transaction(() => {
      const scores = sqlite.prepare(`
        UPDATE score_runs
        SET evidence_json = NULL, valuation_context_json = NULL,
            category_scores_json = NULL, coverage_json = NULL
        WHERE COALESCE(evidence_json, valuation_context_json, category_scores_json, coverage_json) IS NOT NULL
          AND id NOT IN (SELECT MAX(id) FROM score_runs GROUP BY instrument_id)
          AND as_of IS NOT (SELECT as_of FROM market_scan_runs ORDER BY id DESC LIMIT 1)
      `).run();
      const fairValue = sqlite.prepare(`
        DELETE FROM fair_value_runs WHERE id NOT IN (${RETAINED_FAIR_VALUE_IDS})
      `).run();
      return scores.changes + fairValue.changes + pruneSnapshotLogs(sqlite);
    })();
    if (changes > 0) sqlite.exec("VACUUM");
    return changes;
  } finally {
    sqlite.close();
  }
}

export function assertSnapshotFitsRuntime(imagePath: string, compressedPath?: string) {
  const rawBytes = statSync(imagePath).size;
  if (rawBytes > RUNTIME_SNAPSHOT_MAX_BYTES) {
    throw new Error(`Snapshot is ${rawBytes} bytes unpacked; deployment budget is ${RUNTIME_SNAPSHOT_MAX_BYTES} bytes.`);
  }
  if (compressedPath && statSync(compressedPath).size > MAX_COMPRESSED_BYTES) {
    throw new Error(`Compressed snapshot exceeds the ${MAX_COMPRESSED_BYTES}-byte GitHub upload budget.`);
  }
}

export function gzipSqlite(sourcePath: string, destPath: string) {
  return pipeline(createReadStream(sourcePath), createGzip({ level: 9 }), createWriteStream(destPath));
}

export function gunzipSqlite(sourcePath: string, destPath: string) {
  return pipeline(createReadStream(sourcePath), createGunzip(), createWriteStream(destPath));
}

export async function prepareRuntimeSnapshot(sourcePath: string, runtimePath: string) {
  const work = await mkdtemp(join(tmpdir(), "genesis-runtime-"));
  const partial = `${runtimePath}.${randomUUID()}.partial`;
  try {
    const imagePath = join(work, "image.db");
    await gunzipSqlite(sourcePath, imagePath);
    const stripped = compactSnapshot(imagePath);
    assertSnapshotFitsRuntime(imagePath);
    if (stripped) await gzipSqlite(imagePath, partial);
    else await copyFile(sourcePath, partial);
    assertSnapshotFitsRuntime(imagePath, partial);
    await rename(partial, runtimePath);
    return { bytes: (await stat(runtimePath)).size, unpackedBytes: (await stat(imagePath)).size };
  } finally {
    await Promise.all([rm(partial, { force: true }), rm(work, { recursive: true, force: true })]);
  }
}
