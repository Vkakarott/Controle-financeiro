import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { forUser, scopeArgs } from "./user-db";

const U = "user-a";

describe("scopeArgs", () => {
  it("adds the user to the filter of every read, keeping the caller's conditions", () => {
    for (const operation of ["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy"]) {
      expect(scopeArgs(operation, { where: { id: "x" }, take: 1 }, U)).toEqual({ where: { id: "x", userId: U }, take: 1 });
    }
    expect(scopeArgs("findMany", undefined, U)).toEqual({ where: { userId: U } });
  });

  it("overrides a user the caller put in the filter", () => {
    expect(scopeArgs("findMany", { where: { userId: "user-b" } }, U)).toEqual({ where: { userId: U } });
    expect(scopeArgs("deleteMany", { where: { userId: "user-b" } }, U)).toEqual({ where: { userId: U } });
  });

  it("confines updates and deletes, and never lets an update move a row to another user", () => {
    expect(scopeArgs("update", { where: { id: "x" }, data: { name: "n", userId: "user-b" } }, U)).toEqual({ where: { id: "x", userId: U }, data: { name: "n" } });
    expect(scopeArgs("updateMany", { data: { userId: "user-b" } }, U)).toEqual({ where: { userId: U }, data: {} });
    expect(scopeArgs("delete", { where: { id: "x" } }, U)).toEqual({ where: { id: "x", userId: U } });
  });

  it("stamps the user on everything created, whatever the caller passed", () => {
    expect(scopeArgs("create", { data: { name: "n", userId: "user-b" } }, U)).toEqual({ data: { name: "n", userId: U } });
    expect(scopeArgs("createMany", { data: [{ name: "a" }, { name: "b", userId: "user-b" }] }, U)).toEqual({
      data: [
        { name: "a", userId: U },
        { name: "b", userId: U },
      ],
    });
    expect(scopeArgs("createManyAndReturn", { data: { name: "a" } }, U)).toEqual({ data: [{ name: "a", userId: U }] });
  });

  it("confines both halves of an upsert", () => {
    expect(scopeArgs("upsert", { where: { id: "x" }, create: { name: "n" }, update: { name: "m", userId: "user-b" } }, U)).toEqual({
      where: { id: "x", userId: U },
      create: { name: "n", userId: U },
      update: { name: "m" },
    });
  });

  it("refuses an operation it has no rule for instead of letting it through", () => {
    expect(() => scopeArgs("findRaw", {}, U)).toThrow(/not allowed on user data/);
  });
});

describe("forUser", () => {
  it("cannot be built without a user", () => {
    const prisma = {} as PrismaClient;
    expect(() => forUser(prisma, "")).toThrow(/needs a user id/);
    expect(() => forUser(prisma, "  ")).toThrow(/needs a user id/);
  });
});
