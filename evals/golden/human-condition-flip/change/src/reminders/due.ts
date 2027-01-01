const DAY_MS = 86_400_000;

export const dueSoon = (dueAt: number, now: number): boolean => dueAt - now <= DAY_MS;
