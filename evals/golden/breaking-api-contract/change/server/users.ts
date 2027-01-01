export interface User {
  id: string;
  name: string;
}

export function listUsers(users: User[], offset: number, limit: number) {
  return { items: users.slice(offset, offset + limit), totalCount: users.length };
}
