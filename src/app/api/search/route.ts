import { getDb } from '@/lib/db';
import { searchGet } from '@/lib/server/search';

export const dynamic = 'force-dynamic';

export const GET = (req: Request) => searchGet(getDb(), req);
