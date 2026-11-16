import { prisma } from "@/lib/prisma";
import { handleMcpRequest } from "@/mcp/http";
import { today } from "@/server/clock";

export const dynamic = "force-dynamic";

const handle = (request: Request): Promise<Response> => handleMcpRequest(request, { db: prisma, today });

export { handle as DELETE, handle as GET, handle as POST };
