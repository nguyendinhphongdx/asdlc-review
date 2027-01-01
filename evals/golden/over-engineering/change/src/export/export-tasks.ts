import type { Task } from "../tasks/task";
import "./csv-export-strategy";
import { ExporterFactory } from "./exporter-factory";

export const exportTasks = (tasks: Task[]): string => new ExporterFactory().create("csv").export(tasks);
