import { getDb } from '@/lib/db';
import { artifactDelete, artifactDetail, artifactRename } from '@/lib/server/artifacts';

type Ctx = { params: Promise<{ artifactId: string }> };

export const GET = async (req: Request, ctx: Ctx) =>
  artifactDetail(getDb(), req, (await ctx.params).artifactId);

export const PATCH = async (req: Request, ctx: Ctx) =>
  artifactRename(getDb(), req, (await ctx.params).artifactId);

export const DELETE = async (req: Request, ctx: Ctx) =>
  artifactDelete(getDb(), req, (await ctx.params).artifactId);
