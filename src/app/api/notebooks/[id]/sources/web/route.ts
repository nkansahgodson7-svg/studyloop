import { getDb } from '@/lib/db';
import { webSourceCreate } from '@/lib/server/ingest/web';

export const runtime = 'nodejs';

export const POST = async (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  webSourceCreate(getDb(), req, (await ctx.params).id);
