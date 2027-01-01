import type { Task } from "../tasks/task";

export interface ExportStrategy {
  readonly format: string;
  export(tasks: Task[]): string;
}
