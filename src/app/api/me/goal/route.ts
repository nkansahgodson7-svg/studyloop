import { getDb } from '@/lib/db';
import { dailyGoalPut } from '@/lib/server/summary';

export const PUT = (req: Request) => dailyGoalPut(getDb(), req);
