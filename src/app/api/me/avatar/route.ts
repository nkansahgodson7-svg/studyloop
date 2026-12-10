import { getDb } from '@/lib/db';
import { avatarPut } from '@/lib/server/avatar';

export const PUT = (req: Request) => avatarPut(getDb(), req);
