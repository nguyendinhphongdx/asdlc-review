import { DomainError } from "../errors";
import { projectRepository } from "./project-repository";

export const projectService = {
  list: () => projectRepository.list(),
  async rename(id: string, name: string) {
    const taken = await projectRepository.findByName(name);
    if (taken && taken.id !== id) throw new DomainError("Project name is taken");
    return projectRepository.rename(id, name);
  },
};
