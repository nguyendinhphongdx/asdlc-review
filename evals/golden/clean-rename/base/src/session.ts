export interface Session {
  userId: string;
  expiresAt: number;
}

export function activeUser(session: Session, now: number): string | null {
  if (session.expiresAt <= now) return null;
  return session.userId;
}
