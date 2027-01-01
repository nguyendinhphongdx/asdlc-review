export interface Task {
  id: string;
  done: boolean;
  dueAt: number;
}

export function isOverdue(task: Task, now: number): boolean {
  return !task.done && task.dueAt < now;
}

export function overdueTasks(tasks: Task[], now: number): Task[] {
  return tasks.filter((task) => isOverdue(task, now));
}
