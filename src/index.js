import { ASSETS,FACILITATORS,NETWORK,ROUTES, WALLET,b64json,bodyJson,fail,json,Problem,record } from './common.js';
import {authorize,challenge,commit,redeem} from './payments.js';
import {bazaarFor,discovery} from './discovery.js';
import {extract,prepare,runAI} from './services.js';
export {EdgeLedger} from './ledger.js';

const paths=Object.entries(ROUTES);
const tools=[{name:'list_ai_models',description:'List current AI models and pricing at no charge.',inputSchema:{type:'object',properties:{},additionalProperties:false}},...paths.map(([path,x])=>{
  const schemas={
    ai_chat_completion:{required:['messages'],properties:{model:{type:'string',enum:['llama-3.3-70b','gpt-oss-20b','gemma-4-26b','qwen-coder-32b']},messages:{type:'array',minItems:1,maxItems:16,items:{type:'object',required:['role','content'],properties:{role:{enum:['system','user','assistant']},content:{type:'string'}}}},max_tokens:{type:'integer',minimum:1,maximum:512},temperature:{type:'number',minimum:0,maximum:2}}},
    ai_embeddings:{required:['input'],properties:{model:{enum:['bge-m3','bge-small','bge-large']},input:{oneOf:[{type:'string',maxLength:4000},{type:'array',minItems:1,maxItems:8,items:{type:'string',maxLength:4000}}]}}},
    ai_generate_image:{required:['prompt'],properties:{prompt:{type:'string',maxLength:500},steps:{type:'integer',minimum:1,maximum:4}}},
    web_extract_markdown:{required:['url'],properties:{url:{type:'string',format:'uri'},maxChars:{type:'integer',minimum:1,maximum:30000}}},
  };
  return {name:x.name,description:`${x.name.replaceAll('_',' ')}; ${path}; $${(x.credits/1000).toFixed(3)} on Solana Mainnet.`,inputSchema:{type:'object',additionalProperties:false,...schemas[x.name]}};
})];
const problem=e=>e instanceof Problem ? e : new Problem(500,'INTERNAL_ERROR');
const contents=(data,optional={})=>({structuredContent:data,content:[{type:'text',text:JSON.stringify(data)}],...optional});
const paymentResponse=pay=>pay.success===true ? {'PAYMENT-RESPONSE':b64json(pay)} : {};
async function paid(req,env,ctx,path,resource,fetcher,argumentsFn,meta) {
  const payment=await authorize(req,env,path,resource,fetcher,meta);
  const p=prepare(path,await argumentsFn());
  if(p.units && typeof env.AI?.run!=='function') fail(503,'AI_UNAVAILABLE');
  const receipt=await commit(env,ctx,path,payment,p.units,fetcher);
  try {
    const result=path==='/v1/web/extract'?await extract(p,env,ctx,fetcher):await runAI(path,env,p);
    return {...result,paymentReceipt:receipt};
  } catch(e) { const f=problem(e); f.receipt=receipt;throw f; }
}
async function mcp(req,env,ctx,fetcher,origin) {
  const allowed = req.headers.get('Origin');
  if(allowed && allowed!==origin) return json({error:'ORIGIN_NOT_ALLOWED'},403);
  let r;try{r=await bodyJson(req,48000);}catch(e){return json({jsonrpc:'2.0',id:null,error:{code:-32700,message:problem(e).code}},400);}
  const id=r.id, reply=(result)=>json({jsonrpc:'2.0',id,result});
  const err=(code,message,status=200)=>json({jsonrpc:'2.0',id:id??null,error:{code,message}},status);
  if(r.jsonrpc!=='2.0'||typeof r.method!=='string'||(id!==undefined&&typeof id!=='number'&&typeof id!=='string')) return err(-32600,'Invalid request',400);
  // Never run a paid action from a notification (it has no response channel).
  if(id===undefined) return new Response(null,{status:202});
  if(r.method==='initialize') {
    const requested=r.params?.protocolVersion;
    const version=['2025-03-26','2025-06-18','2025-11-25'].includes(requested)?requested:'2025-11-25';
    return reply({protocolVersion:version,capabilities:{tools:{}},serverInfo:{name:'edge-ai-x402',version:'1.0.0'}});
  }
  if(r.method==='ping')return reply({});
  if(r.method==='tools/list') return reply({tools});
  if(r.method!=='tools/call')return err(-32601,'Method not found');
  const name=r.params?.name;
  if(name==='list_ai_models') return reply(contents(await (await discovery(new Request(origin+'/v1/models'),env)).json()));
  const found=paths.find(([,x])=>x.name===name);
  if(!found)return err(-32602,'Unknown tool');
  const [path]=found, resource={url:`mcp://tool/${name}`,description:name,mimeType:'application/json'};
  try {
    const result=await paid(req,env,ctx,path,resource,fetcher,()=>r.params?.arguments??{},r.params?._meta?.['x402/payment']);
    return reply(contents(result,result.paymentReceipt.success===true?{_meta:{'x402/payment-response':result.paymentReceipt}}:{}));
  } catch(e) {
    const f=problem(e);
    if(f.status===402) return reply(contents({...challenge(env,path,resource),error:f.code},{isError:true}));
    return reply(contents({error:f.code,...(f.receipt?{paymentReceipt:f.receipt}:{})},{isError:true,...(f.receipt?.success===true?{_meta:{'x402/payment-response':f.receipt}}:{})}));
  }
}
export function worker(fetcher=globalThis.fetch) {
  return {async fetch(req,env={},ctx) {
    const u=new URL(req.url), path=u.pathname;
    try {
      if(req.method==='GET'&&path==='/health') return json({status:'ok',version:env.SERVICE_VERSION??'1.0.0',kvBindings:Object.fromEntries(['EDGE_AI_PAYMENT_REPLAY_KV','EDGE_AI_API_KEYS_KV','EDGE_AI_CACHE_KV'].map(k=>[k,Boolean(env[k])])),aiBinding:typeof env.AI?.run==='function',ledgerBinding:Boolean(env.LEDGER),usdcAtaInitialized:env.USDC_ATA_INITIALIZED==='true',assets:env.USDC_ATA_INITIALIZED==='true'?Object.keys(ASSETS):['USDT'],facilitators:Object.values(FACILITATORS),network:NETWORK,settlementWallet:WALLET});
      if(path==='/mcp') return req.method==='POST'?mcp(req,env,ctx,fetcher,u.origin):new Response(null,{status:405,headers:{Allow:'POST'}});
      if(path==='/v1/keys/redeem'&&req.method==='POST') return json(await redeem(env,ctx,await bodyJson(req,4096),fetcher));
      const published=await discovery(req,env,(path,res)=>challenge(env,path,res));
      if(published)return published;
      const route=Object.hasOwn(ROUTES,path)?ROUTES[path]:null;
      if(!route) return json({error:'NOT_FOUND'},404);
      if(req.method!=='POST' && !(req.method==='GET'&&path==='/v1/web/extract'))return json({error:'METHOD_NOT_ALLOWED'},405,{Allow:path==='/v1/web/extract'?'GET, POST':'POST'});
      const resource={url:u.href,description:route.name,mimeType:'application/json'};
      try {
        const result=await paid(req,env,ctx,path,resource,fetcher,()=>req.method==='POST'?bodyJson(req):{url:u.searchParams.get('url'),...(u.searchParams.has('maxChars')?{maxChars:Number(u.searchParams.get('maxChars'))}:{})});
        return json(result,200,paymentResponse(result.paymentReceipt));
      } catch(e) {
        const f=problem(e);
        if(f.status===402) return json({error:f.code},402,{'PAYMENT-REQUIRED':b64json({...challenge(env,path,resource),error:f.code,extensions:bazaarFor(path,req.method)})});
        return json({error:f.code,...(f.receipt?{paymentReceipt:f.receipt}:{})},f.status,f.receipt?paymentResponse(f.receipt):{});
      }
    } catch(e) {const f=problem(e);return json({error:f.code},f.status);}
  }};
}
export default worker();
