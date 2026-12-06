import {bytes,digest,fail,record,ROUTES} from './common.js';

const CHAT={
  'llama-3.3-70b':['@cf/meta/llama-3.3-70b-instruct-fp8-fast',26668,204805],
  'gpt-oss-20b':['@cf/openai/gpt-oss-20b',18182,27273],
  'gemma-4-26b':['@cf/google/gemma-4-26b-a4b-it',9091,27273],
  'qwen-coder-32b':['@cf/qwen/qwen2.5-coder-32b-instruct',60000,90910],
};
const EMBED={'bge-m3':'@cf/baai/bge-m3','bge-small':'@cf/baai/bge-small-en-v1.5','bge-large':'@cf/baai/bge-large-en-v1.5'};
const IMG='@cf/black-forest-labs/flux-1-schnell';
const chars=(s,n)=>typeof s==='string' && s.trim()!=='' && s.length<=n;
const size=(s)=>new TextEncoder().encode(s).length;
const BLOCKED_HOSTS = new Set(['localhost','localhost.localdomain','metadata','metadata.google.internal','metadata.goog','instance-data']);
const BLOCKED_SUFFIXES = ['.localhost','.local','.internal','.arpa','.lan','.localdomain','.test','.invalid','.example','.onion'];
const DNS_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
export function safeUrl(raw) {
  if(!chars(raw,2048)||/[\\\u0000-\u0020\u007f]/u.test(raw)) fail(400,'UNSAFE_URL');
  let u;try{u=new URL(raw);}catch{fail(400,'UNSAFE_URL');}
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port) fail(400,'UNSAFE_URL');
  const host=u.hostname.toLowerCase().replace(/\.$/,'');
  if(!host||host.length>253||host.includes(':')||host.startsWith('[')||/^[0-9.]+$/.test(host)||/^0x[0-9a-f]+$/i.test(host)||!DNS_HOST.test(host)) fail(400,'UNSAFE_URL');
  if(BLOCKED_HOSTS.has(host)||BLOCKED_SUFFIXES.some(s=>host.endsWith(s))) fail(400,'UNSAFE_URL');
  u.hash='';return u;
}
export function prepare(path,d) {
  if(!record(d)) fail(400,'INVALID_ARGUMENTS');
  const neurons=ROUTES[path].neurons;
  if(path==='/v1/chat/completions') {
    const model=d.model??'llama-3.3-70b'; const msgs=d.messages, temp=d.temperature;
    const max=d.max_tokens??256;
    if(!Object.hasOwn(CHAT,model)||!Array.isArray(msgs)||msgs.length<1||msgs.length>16||!msgs.every(m=>record(m)&&['system','user','assistant'].includes(m.role)&&chars(m.content,4096))||!msgs.some(m=>m.role==='user')||!Number.isInteger(max)||max<1||max>512||(temp!=null&&(!Number.isFinite(temp)||temp<0||temp>2))||d.stream===true) fail(400,'INVALID_CHAT_REQUEST');
    const messages=msgs.map(({role,content})=>({role,content}));
    const input=messages.reduce((s,m)=>s+size(m.content),0);
    if(input>4096) fail(400,'CHAT_INPUT_TOO_LARGE');
    const [id,inRate,outRate]=CHAT[model];
    const units=Math.max(neurons,Math.ceil(((input+512)*inRate+max*outRate)*1.10/1_000_000));
    const args={messages, ...(temp!=null?{temperature:temp}:{}), ...(model==='gemma-4-26b'?{max_completion_tokens:max,chat_template_kwargs:{enable_thinking:false}}:{max_tokens:max}),stream:false};
    if(model==='gpt-oss-20b') args.reasoning_effort='low';
    return {model,id,args,units};
  }
  if(path==='/v1/embeddings') {
    const model=d.model??'bge-m3';const text=Array.isArray(d.input)?d.input:[d.input];
    if(!Object.hasOwn(EMBED,model)||!text.length||text.length>8||!text.every(x=>chars(x,4000))||text.reduce((s,x)=>s+x.length,0)>4000) fail(400,'INVALID_EMBEDDINGS_REQUEST');
    return {model,id:EMBED[model],args:{text},units:Math.max(neurons,Math.ceil((text.reduce((s,x)=>s+size(x),0)+32)*0.0021))};
  }
  if(path==='/v1/images/generate') {
    const steps=d.steps??4;
    if(!chars(d.prompt,500)||!Number.isInteger(steps)||steps<1||steps>4||(d.model!=null&&d.model!=='flux-1-schnell')) fail(400,'INVALID_IMAGE_REQUEST');
    return {model:'flux-1-schnell',id:IMG,args:{prompt:d.prompt,steps},units:neurons};
  }
  const maxChars=d.maxChars??12000;
  if(!Number.isInteger(maxChars)||maxChars<=0||maxChars>30000) fail(400,'INVALID_MAX_CHARS');
  return {url:safeUrl(d.url),maxChars,units:0};
}
export async function runAI(path,env,p) {
  let r; try {r=await env.AI.run(p.id,p.args);} catch {fail(502,'AI_INFERENCE_FAILED');}
  if(path==='/v1/chat/completions') {
    const choice=r?.choices?.[0];
    const content=choice?.message?.content ?? r?.response;
    if(typeof content!=='string'||!content) fail(502,'AI_INVALID_RESPONSE');
    return {id:'chatcmpl-'+crypto.randomUUID(),object:'chat.completion',created:Math.floor(Date.now()/1000),model:p.model,choices:[{index:0,message:{role:'assistant',content},finish_reason:choice?.finish_reason==='length'?'length':'stop'}],usage:r.usage??null};
  }
  if(path==='/v1/embeddings') {
    const a=r?.data;
    if(!Array.isArray(a)||a.length!==p.args.text.length||!a.every(x=>Array.isArray(x)&&x.length>0&&x.every(Number.isFinite))) fail(502,'AI_INVALID_RESPONSE');
    return {object:'list',model:p.model,data:a.map((embedding,index)=>({object:'embedding',index,embedding}))};
  }
  if(typeof r?.image!=='string'||!r.image.startsWith('/9j/')) fail(502,'AI_INVALID_RESPONSE');
  return {model:p.model,prompt:p.args.prompt,steps:p.args.steps,mimeType:'image/jpeg',imageBase64:r.image};
}
const LIMIT=512*1024;
const compact=x=>x.trim().replace(/\s+/g,' ');
const mdesc=x=>x.replace(/[\\`*_<>\[\]]/g,'\\$&');
function reference(raw,base) {
  try {const u=new URL(raw,base);if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password)return u.href;}catch{}
  return null;
}
export async function formatHtml(body,url,maxChars) {
  const out={title:'',description:'',canonicalUrl:url.href,headings:[],links:[],wordCount:0,markdown:''};
  const blocks=[], loose=[]; let title='', block=null, anchor=null, anchorText='';
  const clean=new HTMLRewriter().on('script,style,noscript,template,svg,iframe,nav,footer,form,aside,object,embed,[hidden]',{element:e=>e.remove()}).transform(new Response(body));
  const rw=new HTMLRewriter().on('title',{text:t=>title+=t.text})
    .on('meta[name="description"]',{element:e=>{out.description||=compact(e.getAttribute('content')??'').slice(0,2048);}})
    .on('link[rel="canonical"]',{element:e=>{out.canonicalUrl=reference(e.getAttribute('href')??'',url)??out.canonicalUrl;}})
    .on('h1,h2,h3,h4,h5,h6,p,li,blockquote,pre',{element:e=>{
      const b={tag:e.tagName,parts:[], parent:block};block=b;blocks.push(b);
      e.onEndTag(()=>{if(block===b)block=b.parent;});
    }})
    .on('a[href]',{element:e=>{const l=reference(e.getAttribute('href'),url); if(l && out.links.length<30){anchor=l;anchorText='';e.onEndTag(()=>{if(anchor===l){if(!out.links.some(x=>x.url===l))out.links.push({url:l,text:compact(anchorText).slice(0,200)});anchor=null;}});}}})
    .on('body',{text:t=>{if(anchor)anchorText+=t.text;if(block)block.parts.push(t.text);else loose.push(t.text);}});
  await rw.transform(clean).arrayBuffer();
  out.title=compact(title).slice(0,500);
  const md=[];
  for(const b of blocks) {
    const text=compact(b.parts.join(''));if(!text)continue;
    if(/^h[1-6]$/.test(b.tag)){const level=+b.tag[1];if(out.headings.length<100)out.headings.push({level,text:text.slice(0,500)});md.push('#'.repeat(level)+' '+mdesc(text));}
    else md.push((b.tag==='li'?'- ':b.tag==='blockquote'?'> ':'')+mdesc(text));
  }
  const text=compact(loose.join('')); if(text)md.push(mdesc(text));
  out.markdown=md.join('\n\n').slice(0,maxChars);out.wordCount=compact(out.markdown).match(/[\p{L}\p{N}]+/gu)?.length??0;
  return out;
}
export async function extract(p,env,ctx,fetcher) {
  let url=p.url;
  const cache=env.EDGE_AI_CACHE_KV;
  const key='extract:v1:'+await digest(`${url.href}\n${p.maxChars}`);
  try {const hit=await cache?.get(key,'json');if(hit)return hit;} catch {}
  const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),6000);
  try {
    for(let redirects=0;redirects<=3;redirects++) {
      const r=await fetcher(url.href,{method:'GET',redirect:'manual',signal:controller.signal,headers:{Accept:'text/html,application/xhtml+xml','User-Agent':'edge-ai-x402-extractor/1.0'}});
      if([301,302,303,307,308].includes(r.status)) {
        const location=r.headers.get('Location');void r.body?.cancel().catch(()=>{});
        if(redirects===3||!location) fail(502,'UPSTREAM_REDIRECT_LIMIT');
        // Resolve the redirect without credentials and re-run the exact egress allowlist.
        url=safeUrl(new URL(location,url).href);continue;
      }
      if(!r.ok || !/^(text\/html|application\/xhtml\+xml)(;|$)/i.test(r.headers.get('Content-Type')??'')) fail(502,'UPSTREAM_NOT_HTML');
      if(Number(r.headers.get('Content-Length'))>LIMIT){void r.body?.cancel().catch(()=>{});fail(502,'UPSTREAM_BODY_TOO_LARGE');}
      const page=await formatHtml(await bytes(r.body,LIMIT,502,'UPSTREAM_BODY_TOO_LARGE'),url,p.maxChars);
      if(cache&&ctx?.waitUntil)ctx.waitUntil(Promise.resolve().then(()=>cache.put(key,JSON.stringify(page),{expirationTtl:120})).catch(()=>{}));
      return page;
    }
  } catch(e) {if(e?.status)throw e;fail(controller.signal.aborted?504:502,controller.signal.aborted?'UPSTREAM_TIMEOUT':'EXTRACTION_FAILED');}
  finally {clearTimeout(timer);}
}
