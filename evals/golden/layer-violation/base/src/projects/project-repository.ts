import { prisma } from "../prisma";

export const projectRepository = {
  list: () => prisma.project.findMany({ where: { archivedAt: null } }),
  rename: (id: string, name: string) => prisma.project.update({ where: { id }, data: { name } }),
  findByName: (name: string) => prisma.project.findFirst({ where: { name } }),
};
