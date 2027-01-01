interface UserPage {
  items: { id: string; name: string }[];
  total: number;
}

export async function loadUserTable(page: number, pageSize: number) {
  const response = await fetch(`/api/users?offset=${page * pageSize}&limit=${pageSize}`);
  const body = (await response.json()) as UserPage;
  return { rows: body.items, pageCount: Math.ceil(body.total / pageSize) };
}
