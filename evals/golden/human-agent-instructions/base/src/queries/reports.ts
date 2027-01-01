export const reportById = (id: string) => ({ text: "SELECT id, title FROM reports WHERE id = $1", values: [id] });
