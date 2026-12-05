import { getDb } from '@/lib/db';
import { artifactsList } from '@/lib/server/artifacts';

export const GET = async (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  artifactsList(getDb(), req, (await ctx.params).id);
