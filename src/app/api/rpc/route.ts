import { EDGENET_RPC } from "@/lib/edgenet/constants";

const ALLOWED = new Set([
  "getVersion",
  "getSlot",
  "getBalance",
  "getLatestBlockhash",
  "requestAirdrop",
  "sendTransaction",
  "getSignatureStatuses",
  "getTransaction",
]);

const MAX_BODY = 256 * 1024;

interface RpcRequest {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: unknown[];
}

export async function POST(request: Request): Promise<Response> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BODY) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } }, { status: 413 });
  }
  let body: RpcRequest;
  try {
    body = (await request.json()) as RpcRequest;
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const method = body.method ?? "";
  if (!ALLOWED.has(method)) {
    return Response.json(
      { jsonrpc: "2.0", id: body.id ?? null, error: { code: -32601, message: `Method not allowed: ${method}` } },
      { status: 400 },
    );
  }
  const params = Array.isArray(body.params) ? [...body.params] : [];
  if (method === "getTransaction") {
    const options =
      params[1] && typeof params[1] === "object" ? { ...(params[1] as Record<string, unknown>) } : {};
    options.maxSupportedTransactionVersion = 2;
    params[1] = options;
  }
  try {
    const upstream = await fetch(EDGENET_RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: body.id ?? 1, method, params }),
      cache: "no-store",
    });
    const text = await upstream.text();
    return new Response(text, {
      status: upstream.ok ? 200 : upstream.status,
      headers: { "content-type": "application/json" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upstream RPC failed";
    return Response.json(
      { jsonrpc: "2.0", id: body.id ?? null, error: { code: -32000, message } },
      { status: 502 },
    );
  }
}
