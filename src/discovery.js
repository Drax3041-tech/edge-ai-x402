import {ASSETS as SOLANA_ASSETS} from "./common.js";
const NAME = "Edge AI x402";
const VERSION = "1.0.0";
const NETWORK = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const PAY_TO = "CU3jGXaBX3TLR24iY9SPcoFWbg5vKpyFKQMjuk9DFckt";
const ASSETS = ["USDC", "USDT"];
const FACILITATORS = ["PayAI", "Dexter"];
const SAMPLE_URL = "https://example.com";
const EXTRACT_NOTE = "Supports public HTTP/HTTPS URLs; IP literals, non-standard ports, loopback, and private/internal hosts are blocked.";
const REDEEM_NOTE = "To redeem a key pack, the transfer must carry the product-specific on-chain memo and redemption requires a signature from the payer wallet. A transaction signature alone is not sufficient. Do not send a bare transfer.";
const REDEEM_MEMO = "edge-ai-x402:v1:redeem:<packId>";
const REDEEM_PROOF = "edge-ai-x402:v1\nredeem:<packId>:<asset>\n<transaction>";
const DIRECT_PROOF = "edge-ai-x402:v1\n<tool_name>:<asset>\n<transaction>";
const DIRECT_HEADERS = ["X-Solana-Tx", "X-Solana-Payer", "X-Solana-Proof"];
const PLANS = [
  { id: "starter_1", priceUsd: "1", credits: 1200, expiresInDays: 30 },
  { id: "builder_5", priceUsd: "5", credits: 6500, expiresInDays: 30 },
  { id: "pro_15", priceUsd: "15", credits: 25000, expiresInDays: 30 },
];
const MODEL_IDS = {
  chat: ["llama-3.3-70b", "gpt-oss-20b", "gemma-4-26b", "qwen-coder-32b"],
  embeddings: ["bge-m3", "bge-small", "bge-large"],
  image: ["flux-1-schnell"],
};
const MODELS = {
  object: "list",
  data: Object.entries(MODEL_IDS).flatMap(([type, ids]) =>
    ids.map((id) => ({ id, object: "model", type }))),
};

const str = { type: "string" };
const int = { type: "integer" };
const array = (items) => ({ type: "array", items });
const obj = (properties, required = Object.keys(properties)) => ({ type: "object", properties, required });
const enumeration = (values) => ({ type: "string", enum: values });
const literal = (value) => ({ const: value });
const urlSchema = { type: "string", format: "uri", description: EXTRACT_NOTE };
const maxCharsSchema = { type: "integer", minimum: 1, description: "Limit the Markdown output length." };
const receiptSchema = { type: ["object", "string", "null"], description: "Payment receipt; null for the static sample." };
const usageSchema = { type: ["object", "null"], description: "Actual usage when reported by the provider; otherwise null." };
const modelsSchema = obj({
  object: literal("list"),
  data: array(obj({ id: str, object: literal("model"), type: enumeration(Object.keys(MODEL_IDS)) })),
});
const extractSchema = obj({
  title: str, description: str, canonicalUrl: { type: "string", format: "uri" },
  headings: array(obj({ level: { type: "integer", minimum: 1, maximum: 6 }, text: str })),
  links: array(obj({ url: { type: "string", format: "uri" }, text: str })),
  wordCount: { type: "integer", minimum: 0 }, markdown: str, paymentReceipt: receiptSchema,
});
const sample = {
  title: "Example Domain",
  description: "Static extraction sample",
  canonicalUrl: SAMPLE_URL,
  headings: [{ level: 1, text: "Example Domain" }],
  links: [],
  wordCount: 12,
  markdown: "# Example Domain\n\nThis is a static, illustrative response; no website was fetched.",
  paymentReceipt: null,
};
const chatMessage = obj({ role: enumeration(["system", "user", "assistant"]), content: str });
const routes = [
  {
    method: "POST", path: "/v1/chat/completions", id: "createChatCompletion",
    tool: "ai_chat_completion", summary: "Generate a chat completion", priceUsd: "0.001",
    description: "Text only; at most 16 messages and 4096 UTF-8 bytes of combined message content. Streaming is not supported.",
    input: obj({
      model: enumeration(MODEL_IDS.chat), messages: { ...array(chatMessage), minItems: 1, maxItems: 16 },
      max_tokens: { type: "integer", minimum: 1, maximum: 512 },
      temperature: { type: "number", minimum: 0, maximum: 2 },
      stream: literal(false),
    }, ["model", "messages"]),
    example: { model: "llama-3.3-70b", messages: [{ role: "user", content: "Say hello in one sentence." }] },
    output: obj({
      id: str, object: literal("chat.completion"), model: str,
      choices: array(obj({ index: int, message: chatMessage, finish_reason: str }, ["index", "message"])),
      usage: usageSchema, paymentReceipt: receiptSchema,
    }, ["choices"]),
    result: { model: "llama-3.3-70b", choices: [{ index: 0, message: { role: "assistant", content: "Hello!" } }] },
  },
  {
    method: "POST", path: "/v1/embeddings", id: "createEmbeddings",
    tool: "ai_embeddings", summary: "Embed text as numeric vectors", priceUsd: "0.001",
    input: obj({ model: enumeration(MODEL_IDS.embeddings), input: { anyOf: [str, { ...array(str), minItems: 1 }] } }),
    example: { model: "bge-m3", input: "Explain edge inference." },
    output: obj({
      object: literal("list"), model: str,
      data: array(obj({ index: int, embedding: array({ type: "number" }) })),
      usage: usageSchema, paymentReceipt: receiptSchema,
    }, ["data"]),
    result: { model: "bge-m3", data: [{ index: 0, embedding: [0.024, -0.013] }] },
  },
  {
    method: "POST", path: "/v1/images/generate", id: "generateImage",
    tool: "ai_generate_image", summary: "Generate an image from a prompt", priceUsd: "0.005",
    input: obj({ model: enumeration(MODEL_IDS.image), prompt: str, steps: { type: "integer", minimum: 1, maximum: 4 } }, ["prompt"]),
    example: { model: "flux-1-schnell", prompt: "A watercolor of a mountain at sunrise.", steps: 2 },
    output: obj({
      model: str, prompt: str, steps: int, mimeType: literal("image/jpeg"),
      imageBase64: str, paymentReceipt: receiptSchema,
    }, ["model", "mimeType", "imageBase64"]),
    result: { model: "flux-1-schnell", prompt: "A watercolor of a mountain at sunrise.", steps: 2, mimeType: "image/jpeg", imageBase64: "/9j/4AAQSkZJRg..." },
  },
  {
    method: "POST", path: "/v1/web/extract", id: "createWebExtraction",
    tool: "web_extract_markdown",
    summary: "Extract clean Markdown from a public URL", description: EXTRACT_NOTE, priceUsd: "0.002",
    input: obj({ url: urlSchema, maxChars: maxCharsSchema }, ["url"]), example: { url: SAMPLE_URL },
    output: extractSchema, result: sample,
  },
];
const getExtractRoute = {
  method: "GET", path: "/v1/web/extract", id: "getWebExtraction",
  summary: "Extract clean Markdown from a public URL", description: EXTRACT_NOTE, priceUsd: "0.002",
  input: obj({ url: urlSchema, maxChars: maxCharsSchema }, ["url"]), example: { url: SAMPLE_URL },
  output: extractSchema, result: sample,
};

const payInfo = ({ priceUsd, tool }) => ({
  protocol: "x402", protocols: [{ x402: {} }], x402Version: 2, scheme: "exact", priceUsd,
  network: NETWORK, assets: ASSETS, facilitators: FACILITATORS, payTo: PAY_TO,
  requiredHeader: "PAYMENT-REQUIRED", signatureHeader: "PAYMENT-SIGNATURE",
  memo: "Read the exact signed memo in accepts[].extra.memo.",
  directPayment: {
    memo: "edge-ai-x402:v1:" + (tool ?? "web_extract_markdown"),
    requiredHeaders: DIRECT_HEADERS, assetHeader: "X-Solana-Asset", defaultAsset: "USDC",
    proofMessage: DIRECT_PROOF, proofEncoding: "base58 Ed25519 signature over UTF-8 message",
  },
});
const paymentOption = obj({
  scheme: literal("exact"), network: literal(NETWORK),
  amount: { type: "string", pattern: "^[0-9]+$" }, asset: str, payTo: literal(PAY_TO),
  maxTimeoutSeconds: int, extra: { type: "object" },
}, ["scheme", "network", "amount", "asset", "payTo", "maxTimeoutSeconds"]);
const resourceSchema = obj({ url: { type: "string", format: "uri" }, description: str, mimeType: str });
const paymentRequiredSchema = obj({
  x402Version: literal(2), error: str, resource: resourceSchema,
  accepts: array(paymentOption), extensions: { type: "object" },
}, ["x402Version", "resource", "accepts"]);
const errorSchema = obj({ error: str });
const planSchema = obj({
  id: enumeration(PLANS.map(({ id }) => id)), priceUsd: str, credits: int, expiresInDays: literal(30),
});
const packIdSchema = enumeration(PLANS.map(({ id }) => id));
const directAssetSchema = enumeration(["USDC", "USDT", "SOL"]);
const mcpToolSchema = obj({
  name: str, description: str, inputSchema: { type: "object" }, outputSchema: { type: "object" },
  "x-payment-info": { type: "object" },
}, ["name", "description", "inputSchema"]);
const serverCardSchema = obj({
  name: str, version: str, description: str, url: { type: "string", format: "uri" },
  transport: literal("streamable-http"), tools: array(mcpToolSchema),
});
const manifestSchema = obj({
  name: str, version: str, x402Version: literal(2), network: literal(NETWORK),
  assets: array(enumeration(ASSETS)), facilitators: array(enumeration(FACILITATORS)), payTo: literal(PAY_TO),
  resources: array(obj({
    method: enumeration(["GET", "POST"]), path: str, resource: resourceSchema, priceUsd: str,
    accepts: array(paymentOption), extensions: obj({
      bazaar: obj({ info: { type: "object" }, schema: { type: "object" } }),
    }),
    paymentRequired: paymentRequiredSchema,
  }, ["method", "path", "resource", "priceUsd", "accepts", "extensions"])),
  keyPacks: obj({ redeemPath: str, requirements: str, plans: array(planSchema), memo: str, proofMessage: str }),
});
const jsonContent = (schema, example) => ({
  "application/json": { schema, ...(example !== undefined ? { example } : {}) },
});
const response = (description, schema, example) => ({ description, content: jsonContent(schema, example) });
const requestBody = (schema, example) => ({ required: true, content: jsonContent(schema, example) });
const free = (summary, success, fields = {}) => ({ summary, security: [], responses: { 200: success }, ...fields });
const textResponse = (description, mime) => ({ description, content: { [mime]: { schema: str } } });
const rpcId = { type: ["string", "integer", "null"] };

function openapi(origin) {
  const manifest = response("x402 v2 discovery manifest", manifestSchema);
  const paths = {
    "/": { get: free("Product overview", textResponse("Landing page", "text/html")) },
    "/health": { get: free("Check service health", response("Health status", obj({ ok: { type: "boolean" } }, []))) },
    "/v1/models": { get: free("List available models", response("Model catalog", modelsSchema, MODELS)) },
    "/v1/web/extract/sample": { get: free("Preview web extraction output", response("Static sample", extractSchema, sample)) },
    "/openapi.json": { get: free("Read the OpenAPI document", response("OpenAPI 3.1 document", obj({
      openapi: str, info: obj({ title: str, version: str }), paths: { type: "object" },
    }))) },
    "/.well-known/x402": { get: free("Discover x402 resources", manifest) },
    "/.well-known/x402.json": { get: free("Discover x402 resources", manifest) },
    "/.well-known/paycheck.json": { get: free("Lumiere PayCheck seller declaration", response("PayCheck declaration", obj({ payTo: array(str), requests: { type: "object" } }))) },
    "/.well-known/mcp/server-card.json": { get: free("Discover MCP tools", response("MCP server card", serverCardSchema)) },
    "/llms.txt": { get: free("Read plain-text service guidance", textResponse("Service guide", "text/plain")) },
    "/v1/keys/redeem": { post: free("Redeem a payer-authorized key pack",
      response("Key pack granted", obj({
        apiKey: str, packId: packIdSchema, credits: int, expiresAt: { type: "string", format: "date-time" },
      })),
      {
        description: REDEEM_NOTE + " Required memo: " + REDEEM_MEMO
          + ". SPL assets use transferChecked; SOL uses a System Program transfer and a conservative SOL quote at the transaction time.",
        "x-key-pack-plans": PLANS,
        requestBody: requestBody(obj({
          packId: packIdSchema, asset: directAssetSchema,
          transaction: { type: "string", description: "Base58 Solana transaction signature." },
          payer: { type: "string", description: "Base58 payer wallet address." },
          proof: { type: "string", description: "Base58 Ed25519 payer signature over this UTF-8 message:\n" + REDEEM_PROOF },
        })),
      }) },
    "/mcp": { post: free("Exchange MCP JSON-RPC messages",
      response("JSON-RPC result or error", obj({
        jsonrpc: literal("2.0"), id: rpcId, result: { type: "object" }, error: obj({ code: int, message: str }),
      }, ["jsonrpc", "id"])),
      {
        description: "MCP transport has no entry fee. Individual paid operations are identified in the server card.",
        requestBody: requestBody(obj({
          jsonrpc: literal("2.0"), id: rpcId, method: str, params: { type: "object" },
        }, ["jsonrpc", "method"]), { jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }) },
  };
  for (const route of routes) {
    const operation = {
      operationId: route.id, summary: route.summary,
      ...(route.description ? { description: route.description } : {}),
      security: [{ paymentSignature: [] }, { apiCredits: [] }, { solanaTransaction: [], solanaPayer: [], solanaProof: [] }],
      "x-payment-info": payInfo(route),
      parameters: [
        ...(route.method === "GET" ? [
          { name: "url", in: "query", required: true, schema: urlSchema, example: SAMPLE_URL },
          { name: "maxChars", in: "query", required: false, schema: maxCharsSchema },
        ] : []),
        { name: "X-Solana-Asset", in: "header", required: false, schema: { ...directAssetSchema, default: "USDC" },
          description: "Asset selector for direct payer-authorized payment; not used for x402." },
      ],
      ...(route.method === "POST" ? { requestBody: requestBody(route.input, route.example) } : {}),
      responses: {
        200: response("Successful result", route.output, route.result),
        400: response("Invalid request", errorSchema),
        402: {
          ...response("Payment required; read PAYMENT-REQUIRED for exact current on-chain terms", errorSchema),
          headers: { "PAYMENT-REQUIRED": { description: "Base64-encoded x402 v2 payment-required object", schema: str } },
        },
      },
    };
    (paths[route.path] ??= {})[route.method.toLowerCase()] = operation;
  }
  return {
    openapi: "3.1.0", info: { title: NAME, version: VERSION, description: "Metered edge AI inference (Llama 3.3 70B, GPT-OSS 20B, Gemma 4, Qwen Coder, BGE-M3 embeddings, FLUX.1 schnell) and clean Markdown web extraction on Solana Mainnet.", "x-guidance": "Read PAYMENT-REQUIRED before signing. Settlement is Solana Mainnet only. Use GET /v1/models and GET /v1/web/extract/sample for free previews." },
    servers: [{ url: origin }], paths,
    components: { securitySchemes: {
      paymentSignature: { type: "apiKey", in: "header", name: "PAYMENT-SIGNATURE",
        description: "Base64-encoded x402 v2 payment payload authorized by the payer." },
      apiCredits: { type: "apiKey", in: "header", name: "X-API-Key" },
      solanaTransaction: { type: "apiKey", in: "header", name: DIRECT_HEADERS[0] },
      solanaPayer: { type: "apiKey", in: "header", name: DIRECT_HEADERS[1] },
      solanaProof: { type: "apiKey", in: "header", name: DIRECT_HEADERS[2] },
    } },
  };
}

// Bazaar's schema describes the shape of info, with the endpoint schema
// nested under its query/body field; it is not the endpoint schema itself.
function bazaar(route) {
  const query = route.method === "GET";
  const key = query ? "queryParams" : "body";
  return {
    info: {
      input: {
        type: "http", method: route.method, ...(!query && { bodyType: "json" }),
        [key]: route.example,
      },
      output: { type: "json", example: route.result },
    },
    schema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      ...obj({
        input: {
          ...obj({
            type: { type: "string", const: "http" },
            method: { type: "string", const: route.method },
            ...(!query && { bodyType: { type: "string", const: "json" } }),
            [key]: route.input,
          }),
          additionalProperties: false,
        },
        output: obj({ type: { type: "string", const: "json" }, example: route.output }, ["type"]),
      }),
    },
  };
}

export function bazaarFor(path, method) {
  const route=(path==="/v1/web/extract" && method==="GET") ? getExtractRoute : routes.find(r=>r.path===path && r.method===method);
  return route ? {bazaar:bazaar(route)} : undefined;
}

async function manifest(origin, challenge) {
  const resources = await Promise.all(routes.map(async (route) => {
    const url = new URL(route.path, origin);
    if (route.method === "GET") url.search = new URLSearchParams(route.example).toString();
    const resource = { url: url.href, description: route.description || route.summary, mimeType: "application/json" };
    const extensions = { bazaar: bazaar(route) };
    const terms = typeof challenge === "function" ? await challenge(route.path, { ...resource }) : undefined;
    const accepts = terms?.x402Version === 2 && Array.isArray(terms.accepts)
      ? terms.accepts.filter((a) => a?.scheme === "exact" && a.network === NETWORK && a.payTo === PAY_TO)
      : [];
    return {
      method: route.method, path: route.path, resource, ...payInfo(route), accepts,
      extensions: { ...terms?.extensions, ...extensions },
      ...(terms?.x402Version === 2 ? { paymentRequired: {
        ...terms, resource, accepts, extensions: { ...terms.extensions, ...extensions },
      } } : {}),
    };
  }));
  return {
    name: NAME, version: VERSION, x402Version: 2, network: NETWORK, assets: ASSETS, facilitators: FACILITATORS,
    payTo: PAY_TO, resources, openapi: new URL("/openapi.json", origin).href,
    mcpServerCard: new URL("/.well-known/mcp/server-card.json", origin).href,
    keyPacks: {
      redeemPath: "/v1/keys/redeem", requirements: REDEEM_NOTE, plans: PLANS,
      memo: REDEEM_MEMO, proofMessage: REDEEM_PROOF,
    },
  };
}

function serverCard(origin) {
  return {
    name: "edge-ai-x402", title: NAME, version: VERSION,
    description: "Edge AI inference and public web-to-Markdown extraction on Solana Mainnet",
    url: new URL("/mcp", origin).href, transport: "streamable-http",
    capabilities: { tools: {} },
    tools: [
      { name: "list_ai_models", description: "List available models", inputSchema: obj({}), outputSchema: modelsSchema },
      ...routes.filter(({ tool }) => tool).map((route) => ({
        name: route.tool, description: route.description || route.summary,
        inputSchema: route.input, outputSchema: route.output, "x-payment-info": payInfo(route),
      })),
    ],
  };
}

const json = (value) => Response.json(value);
const asText = (body, mime) => new Response(body, { headers: { "content-type": mime + "; charset=utf-8", "x-content-type-options": "nosniff" } });

const llms = [
  "# Edge AI x402", "",
  "> Metered AI inference and public web-to-Markdown extraction. Solana Mainnet only (USDC or USDT via x402 v2; PayAI and Dexter).",
  "", "## Discovery", "",
  "- [OpenAPI 3.1](/openapi.json): Request and response schemas.",
  "- [x402 manifest](/.well-known/x402): Payment metadata, methods and Bazaar examples.",
  "- [PayCheck declaration](/.well-known/paycheck.json): Payout wallet and test requests.",
  "- [MCP server card](/.well-known/mcp/server-card.json): Tools for the POST /mcp transport.",
  "- [Model catalog](/v1/models): Free request.",
  "- [Extraction sample](/v1/web/extract/sample): Free static example.",
  "", "## Paid HTTP operations", "",
  ...routes.map((route) => "- " + route.method + " " + route.path + " — $" + route.priceUsd + " per call."),
  "", EXTRACT_NOTE, "GET example: /v1/web/extract?url=https%3A%2F%2Fexample.com",
  "Read the operation's PAYMENT-REQUIRED header before authorizing payment; retry with PAYMENT-SIGNATURE.",
  "", "## Key packs", "",
  ...PLANS.map((p) => "- " + p.id + ": $" + p.priceUsd + " / " + p.credits + " credits / " + p.expiresInDays + " days."),
  "POST /v1/keys/redeem. " + REDEEM_NOTE,
  "See the OpenAPI document for the exact memo and payer proof message.", "",
].join("\n");

const landing = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${NAME}</title><style>
body{font:1rem/1.6 system-ui,sans-serif;max-width:50rem;margin:3rem auto;padding:0 1.25rem;color:#e8edf7;background:#101827}
h1,h2{line-height:1.2}a{color:#a9c9ff}table{border-collapse:collapse;width:100%}th,td{text-align:left;border-bottom:1px solid #43506a;padding:.5rem}
code{overflow-wrap:anywhere}nav a{display:inline-block;margin-right:1rem}
</style></head><body><main>
<h1>${NAME}</h1><p>Pay per request for chat, embeddings, images, and Markdown extraction. x402 v2 on Solana Mainnet only: USDC and USDT via PayAI and Dexter.</p>
<nav aria-label="Developer resources"><a href="/openapi.json">OpenAPI</a><a href="/.well-known/x402">x402 manifest</a><a href="/.well-known/mcp/server-card.json">MCP tools</a><a href="/v1/models">Models</a><a href="/llms.txt">llms.txt</a></nav>
<h2>Per-request prices</h2><table><thead><tr><th scope="col">Operation</th><th scope="col">USD</th></tr></thead><tbody>
${routes.map((r) => '<tr><td><code>' + r.method + ' ' + r.path + '</code></td><td>$' + r.priceUsd + '</td></tr>').join("")}
</tbody></table>
<p>${EXTRACT_NOTE} <a href="/v1/web/extract/sample">See the free sample</a>.</p>
<h2>Quick start</h2><pre><code>curl -i -X POST https://edge-ai-x402.nguyenthanhnam-pye.workers.dev/v1/chat/completions</code></pre>
<p>Decode the PAYMENT-REQUIRED header and use an x402 client to sign the Solana payment. For a remote MCP client, add <code>https://edge-ai-x402.nguyenthanhnam-pye.workers.dev/mcp</code> as a Streamable HTTP server.</p>
<h2>Key packs</h2><ul>${PLANS.map((p) => '<li><code>' + p.id + '</code>: $' + p.priceUsd + ' for ' + p.credits + ' credits (30 days)</li>').join("")}</ul>
<p>${REDEEM_NOTE}</p>
<details><summary>Prepare a Solana Pay transfer (then redeem manually)</summary>
<p>Only use these links if your wallet supports Solana Mainnet and can sign the separate payer proof. The links only prepare a transfer; they don’t issue a key. Follow <a href="/openapi.json">the redemption instructions</a> and redeem within 24 hours of payment.</p>
<ul>${PLANS.map((p) => {
  const links=ASSETS.map(symbol=>{
    const q=new URLSearchParams({amount:p.priceUsd,'spl-token':SOLANA_ASSETS[symbol].mint,label:NAME,message:'Transfer only; redeem separately with payer proof',memo:'edge-ai-x402:v1:redeem:'+p.id});
    return '<a href="solana:'+PAY_TO+'?'+q.toString().replaceAll('&','&amp;')+'">'+symbol+'</a>';
  });
  return '<li>'+p.id+' ($'+p.priceUsd+'): '+links.join(' · ')+'</li>';
}).join("")}</ul></details>
</main></body></html>`;

// The caller owns the inference, settlement, MCP transport, health and redemption handlers.
export async function discovery(request, _env, challenge) {
  if (request.method !== "GET") return undefined;
  const { pathname, origin } = new URL(request.url);
  switch (pathname) {
    case "/": return asText(landing, "text/html");
    case "/v1/models": return json(MODELS);
    case "/v1/web/extract/sample": return json(sample);
    case "/openapi.json": return json(openapi(origin));
    case "/.well-known/x402": {
      const m=await manifest(origin,challenge);
      return json({version:1,resources:[...new Set(m.resources.map(r=>r.resource.url))]});
    }
    case "/.well-known/x402.json": return json(await manifest(origin, challenge));
    case "/.well-known/paycheck.json": return Response.json({
      payTo: [PAY_TO],
      requests: {
        "/v1/chat/completions": {
          method: "POST",
          body: { model: "llama-3.3-70b", messages: [{ role: "user", content: "Say hello in one sentence." }], max_tokens: 64 },
        },
        "/v1/embeddings": {
          method: "POST",
          body: { model: "bge-m3", input: "Solana x402 edge inference" },
        },
        "/v1/images/generate": {
          method: "POST",
          body: { model: "flux-1-schnell", prompt: "Minimalist geometric sunrise icon", steps: 2 },
        },
        "/v1/web/extract": {
          method: "GET",
          query: { url: SAMPLE_URL },
        },
      },
    }, { headers: { "cache-control": "public, max-age=300" } });
    case "/.well-known/mcp/server-card.json": return json(serverCard(origin));
    case "/llms.txt": return asText(llms, "text/plain");
    default: return undefined;
  }
}
