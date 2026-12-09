import { handlePlanPost } from "@/lib/agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return handlePlanPost(request);
}
