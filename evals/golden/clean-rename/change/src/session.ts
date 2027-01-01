export interface Session {
  userId: string;
  expiresAt: number;
}

export const isExpired = (session: Session, now: number): boolean => session.expiresAt <= now;

export function activeUser(session: Session, now: number): string | null {
  return isExpired(session, now) ? null : session.userId;
}
