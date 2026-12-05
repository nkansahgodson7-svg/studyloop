import { getDb } from '@/lib/db';
import { cardsExport } from '@/lib/server/card-export';

export const GET = async (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  cardsExport(getDb(), req, (await ctx.params).id);
