export const NETWORK = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';
export const WALLET = 'CU3jGXaBX3TLR24iY9SPcoFWbg5vKpyFKQMjuk9DFckt';
export const ASSETS = Object.freeze({ USDC: { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', ata: 'B1vzGkmrQSQhEBb9HBsuC7DpcwdeXUZLVZZYZd8kBjQr' }, USDT: { mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', ata: 'B3wn5B19BwAyV2Zeimb5nQKNEHqyzeebJ5WbG12AanTo' } });
export const FACILITATORS = Object.freeze({payai:'https://facilitator.payai.network', dexter:'https://x402.dexter.cash'});
export const PACKS = Object.freeze({ starter_1:{ usd:1, credits:1200 }, builder_5:{ usd:5, credits:6500 }, pro_15:{ usd:15, credits:25000 } });
export const ROUTES = Object.freeze({ '/v1/chat/completions':{ credits:1, neurons:60, name:'ai_chat_completion' }, '/v1/embeddings':{ credits:1, neurons:20, name:'ai_embeddings' }, '/v1/images/generate':{ credits:5, neurons:120, name:'ai_generate_image' }, '/v1/web/extract':{ credits:2, neurons:0, name:'web_extract_markdown' } });
export class Problem extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
export const fail = (status,code) => { throw new Problem(status,code); };
export const json = (x, status=200, headers={}) => Response.json(x,{status,headers:{'Cache-Control':'no-store', ...headers}});
export const record = x => !!x && typeof x === 'object' && !Array.isArray(x);
export const digest = async x => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', typeof x === 'string' ? new TextEncoder().encode(x) : x)), b=>b.toString(16).padStart(2,'0')).join('');
export const b64json = x => btoa(Array.from(new TextEncoder().encode(JSON.stringify(x)),c=>String.fromCharCode(c)).join(''));
export const decode64 = x => atob(x.replace(/-/g,'+').replace(/_/g,'/'));
export const decodeJson = x => JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(decode64(x), c=>c.charCodeAt(0))));
export async function bytes(body, max, status, code) {
  if (!body) return new Uint8Array();
  const reader = body.getReader(), chunks = []; let n = 0;
  try {
    while (true) {
      const {done,value}=await reader.read(); if (done) break;
      n+=value.byteLength; if(n>max){ void reader.cancel().catch(()=>{}); fail(status,code); } chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const out=new Uint8Array(n); let i=0;
  for (const v of chunks){out.set(v,i);i+=v.length;}
  return out;
}
export async function bodyJson(req, max=32768) {
  const data=await bytes(req.body,max,413,'REQUEST_TOO_LARGE');
  let body; try { body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data)); } catch { fail(400,'INVALID_JSON'); }
  if(!record(body)) fail(400,'INVALID_JSON'); return body;
}
export async function ledger(env, op, x) {
  if (!env.LEDGER) fail(503,'LEDGER_UNAVAILABLE');
  try {
    const res=await env.LEDGER.getByName('edge-ai-v1').fetch('https://ledger.invalid/'+op,{method:'POST',body:JSON.stringify(x)});
    const value=await res.json(); if (!res.ok) fail(res.status,value.code); return value;
  } catch(e) { if (e instanceof Problem) throw e; fail(503,'LEDGER_UNAVAILABLE'); }
}
export const signature = x => validBase58(x,64);
export const pubkey = x => validBase58(x,32);
export function fromBase58(s) {
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'; let n=0n;
  for (const c of s) { const d=alphabet.indexOf(c); if(d<0) throw Error('base58'); n=n*58n+BigInt(d); }
  const out=[]; while(n){out.unshift(Number(n&255n));n>>=8n;} for(const c of s){if(c!=='1') break;out.unshift(0);} return Uint8Array.from(out);
}
function validBase58(x,n) { return typeof x==='string' && /^[1-9A-HJ-NP-Za-km-z]{1,88}$/.test(x) && fromBase58(x).length===n; }
