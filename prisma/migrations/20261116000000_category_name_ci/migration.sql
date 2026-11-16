-- Category names are unique regardless of case ("Casa" and "casa" are the same category).
-- Prisma cannot express an index on an expression, so it lives only here (see schema.prisma).
DROP INDEX "Category_name_key";
CREATE UNIQUE INDEX "Category_name_lower_key" ON "Category" (lower("name"));
