import { createUploadthing, type FileRouter } from 'uploadthing/next';
import { UTApi, UploadThingError } from 'uploadthing/server';
import { getDb } from '@/lib/db';
import { requireUser } from '@/lib/server/auth';
import { INGEST_LIMIT, rateLimit } from '@/lib/server/ratelimit';
import { recordSourceUpload } from '@/lib/server/source-files';

const f = createUploadthing();

const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

export const ourFileRouter = {
  /** Original .pptx decks, uploaded directly from the browser for slide previews. */
  sourceFile: f({ [PPTX_MIME]: { maxFileSize: '64MB', maxFileCount: 1 } })
    .middleware(async ({ req }) => {
      const db = getDb();
      const user = await requireUser(db, req);
      const gate = await rateLimit(db, `upload:${user.id}`, INGEST_LIMIT);
      if (!gate.allowed) {
        throw new UploadThingError({
          code: 'FORBIDDEN',
          message: 'too many uploads — try again later'
        });
      }
      return { userId: user.id };
    })
    .onUploadComplete(async ({ metadata, file }) => {
      // The dashboard can default to public; make privacy explicit regardless.
      await new UTApi().updateACL(file.key, 'private');
      // Only the uploader may later attach this key to a source.
      await recordSourceUpload(getDb(), metadata.userId, file.key);
      return { userId: metadata.userId, key: file.key };
    })
} satisfies FileRouter;

export type OurFileRouter = typeof ourFileRouter;
