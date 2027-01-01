export interface Task {
  id: string;
  done: boolean;
  dueAt: number;
}

export function overdueTasks(tasks: Task[], now: number): Task[] {
  return tasks.filter((task) => !task.done && task.dueAt < now);
}
