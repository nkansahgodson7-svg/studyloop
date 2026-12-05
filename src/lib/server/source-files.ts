import type { Client } from '@libsql/client';
import { UTApi } from 'uploadthing/server';

/**
 * Original uploads live in UploadThing (private ACL). Everything is optional:
 * without UPLOADTHING_TOKEN the app keeps working from extracted text and the
 * preview falls back to text thumbnails.
 */
export function sourceFilesEnabled(): boolean {
  return Boolean(process.env.UPLOADTHING_TOKEN?.trim());
}

let api: UTApi | null = null;

function utapi(): UTApi {
  api ??= new UTApi();
  return api;
}

/** Remembers that `userId` uploaded `key`, so only they can attach it to a source. */
export async function recordSourceUpload(db: Client, userId: number, key: string): Promise<void> {
  await db.execute({
    sql: 'INSERT OR IGNORE INTO source_uploads (file_key, user_id) VALUES (?, ?)',
    args: [key, userId]
  });
}

/**
 * Claims an uploaded file for a new source. Returns the key only when this
 * user uploaded it and it has not been claimed before; the claim is consumed,
 * so one upload can back at most one source. Anything else returns null and
 * the source is created without an original (the cleanup cron removes the
 * unattached file).
 */
export async function claimSourceUpload(
  db: Client,
  userId: number,
  key: string
): Promise<string | null> {
  const result = await db.execute({
    sql: 'DELETE FROM source_uploads WHERE file_key = ? AND user_id = ? RETURNING file_key',
    args: [key, userId]
  });
  return result.rows.length > 0 ? key : null;
}

/** Best-effort removal of a stored original when its source is deleted. */
export async function deleteSourceFile(key: string): Promise<void> {
  if (!sourceFilesEnabled()) return;
  try {
    await utapi().deleteFiles(key);
  } catch {
    // The source row is already gone; an orphaned object is not worth failing on.
  }
}

/** Short-lived signed URL for a private file. */
export async function signedSourceFileUrl(key: string): Promise<string | null> {
  if (!sourceFilesEnabled()) return null;
  try {
    const { ufsUrl } = await utapi().generateSignedURL(key, { expiresIn: '10 minutes' });
    return ufsUrl;
  } catch {
    return null;
  }
}
