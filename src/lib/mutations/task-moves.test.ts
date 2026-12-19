import { expect, it } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { gkBulkUpdateTasks, gkUpdateTaskDetails } from "./tasks";

const database = process.env.TASK_MOVE_TEST_DATABASE_URL;

it.skipIf(!database)(
  "moves lists and project trees atomically, preserving linked work",
  async () => {
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: database }),
    });
    const rollback = new Error("roll back fixture");
    try {
      await expect(
        db.$transaction(
          async (tx) => {
            const user = async (name: string) =>
              tx.user.create({
                data: {
                  fullName: name,
                  email: `${name}-${crypto.randomUUID()}@example.test`,
                },
              });
            const writer = await user("writer");
            const reader = await user("reader");
            const company = await tx.company.create({
              data: { name: "Move test" },
            });
            const group = await tx.projectGroup.create({
              data: {
                ownerId: writer.id,
                name: "Group",
                uniqueName: "group",
                companyId: company.id,
              },
            });
            const project = async (name: string) =>
              tx.project.create({
                data: {
                  groupId: group.id,
                  name,
                  uniqueName: name,
                  ownerId: writer.id,
                  members: { create: [{ userId: writer.id, role: "OWNER" }] },
                },
              });
            const source = await project("Source");
            const target = await project("Target");
            await tx.projectMember.create({
              data: {
                userId: reader.id,
                projectId: source.id,
                accessOverride: "READ_WRITE",
              },
            });
            const list = (projectId: number, name: string) =>
              tx.taskList.create({ data: { projectId, name } });
            const a = await list(source.id, "A");
            const b = await list(source.id, "B");
            const c = await list(target.id, "C");
            const task = (title: string, parentId?: number) =>
              tx.task.create({
                data: {
                  title,
                  parentId,
                  projectId: source.id,
                  listId: a.id,
                  createdById: writer.id,
                },
              });
            const outside = await task("Stays behind");
            const parent = await task("Parent", outside.id);
            const child = await task("Child", parent.id);
            const nested = await task("Nested", child.id);
            await tx.task.update({
              where: { id: nested.id },
              data: { archivedAt: new Date() },
            });
            const sibling = await task("Sibling");
            const sameProject = await tx.task.create({
              data: {
                title: "Already here",
                projectId: target.id,
                listId: c.id,
                createdById: writer.id,
              },
            });
            const linked = {
              projectId: source.id,
              itemType: "task",
              itemId: child.id,
            };
            const comment = await tx.comment.create({
              data: { ...linked, body: "review", userId: reader.id },
            });
            const file = await tx.fileRecord.create({
              data: {
                ...linked,
                name: "file",
                uploadedById: writer.id,
                mimeType: "text/plain",
                size: 1,
                driveFileId: "file",
                webViewLink: "",
                downloadUrl: "",
              },
            });
            const time = await tx.timeRecord.create({
              data: {
                projectId: source.id,
                linkItemType: "task",
                linkItemId: child.id,
                userId: reader.id,
                minutes: 12,
                date: new Date(),
              },
            });
            await tx.taskAssignee.createMany({
              data: [writer, reader].map(({ id }) => ({
                taskId: child.id,
                userId: id,
              })),
            });
            const move = (ids: number[], listId: number, actorId = writer.id) =>
              gkBulkUpdateTasks(tx, company.id, actorId, {
                taskIds: ids,
                action: "move",
                listId,
              });
            const get = (id: number) =>
              tx.task.findUniqueOrThrow({ where: { id } });

            await move([parent.id], b.id);
            expect(await get(parent.id)).toMatchObject({
              listId: b.id,
              parentId: outside.id,
            });
            expect((await get(child.id)).listId).toBe(a.id);
            await expect(
              move([parent.id, sibling.id], c.id, reader.id),
            ).rejects.toThrow(/member/);
            await tx.projectMember.create({
              data: {
                projectId: target.id,
                userId: reader.id,
                accessOverride: "READ_ONLY",
              },
            });
            await expect(
              move([parent.id, sibling.id], c.id, reader.id),
            ).rejects.toThrow(/read-only/);
            await tx.projectMember.delete({
              where: {
                projectId_userId: { projectId: target.id, userId: reader.id },
              },
            });
            expect((await get(parent.id)).projectId).toBe(source.id);
            expect(
              await move(
                [parent.id, child.id, sibling.id, sameProject.id],
                c.id,
              ),
            ).toEqual({ updated: 5 });
            for (const row of [parent, child, nested, sibling])
              expect(await get(row.id)).toMatchObject({
                projectId: target.id,
                listId: c.id,
              });
            expect((await get(parent.id)).parentId).toBeNull();
            expect((await get(child.id)).parentId).toBe(parent.id);
            expect((await get(nested.id)).archivedAt).toBeTruthy();
            expect((await get(outside.id)).projectId).toBe(source.id);
            expect(
              await tx.comment.findUnique({ where: { id: comment.id } }),
            ).toMatchObject({ projectId: target.id, userId: reader.id });
            expect(
              await tx.fileRecord.findUnique({ where: { id: file.id } }),
            ).toMatchObject({ projectId: target.id, driveFileId: "file" });
            expect(
              await tx.timeRecord.findUnique({ where: { id: time.id } }),
            ).toMatchObject({ projectId: target.id, minutes: 12 });
            expect(
              await tx.taskAssignee.findMany({ where: { taskId: child.id } }),
            ).toEqual([{ taskId: child.id, userId: writer.id }]);
            await move([parent.id, child.id], c.id);
            expect((await get(child.id)).parentId).toBe(parent.id);
            await gkUpdateTaskDetails(tx, company.id, writer.id, {
              taskId: parent.id,
              title: parent.title,
              projectId: source.id,
              listId: b.id,
              status: parent.status,
              priority: parent.priority,
              description: "",
              tags: [],
              assigneeIds: [],
            });
            expect(await get(child.id)).toMatchObject({
              projectId: source.id,
              listId: b.id,
              parentId: parent.id,
            });
            throw rollback;
          },
          { isolationLevel: "Serializable", timeout: 30000 },
        ),
      ).rejects.toBe(rollback);
    } finally {
      await db.$disconnect();
    }
  },
);
