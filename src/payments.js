import {ASSETS,NETWORK,WALLET,FACILITATORS,PACKS,ROUTES,decode64,decodeJson,digest,fail,fromBase58,pubkey,signature,ledger,record} from './common.js';
const SPL='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SYS='11111111111111111111111111111111';
const MEMO='MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const SPONSORS={payai:'CjNFTjvBhbJJd2B5ePPMHRLx1ELZpa8dwQgGL727eKww',dexter:'DeXterR2kQm8AvRHnNPatWkE46TfAcMeBDjb6FySoAb8'};
const RPC='https://api.mainnet-beta.solana.com';
const PROD='edge-ai-x402:v1:';
export const paymentMemo = name => PROD+name;
const routeInfo=path=>ROUTES[path];
export const amount = path => String(routeInfo(path).credits*1000);
const opMemo=path=>paymentMemo(routeInfo(path).name);
const memoNonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
const agent='edge-ai-x402/1.0';
function mirror(env,ctx, binding, key, value) {
  if(env[binding] && ctx?.waitUntil) ctx.waitUntil(Promise.resolve().then(()=>env[binding].put(key,JSON.stringify(value),{expirationTtl:31*86400})).catch(()=>{}));
}
async function upstream(url, options, fetcher, maxMs=10000) {
  const signal=AbortSignal.timeout(maxMs);
  const r=await fetcher(url,{...options,redirect:'error',signal,headers:{'Content-Type':'application/json',Accept:'application/json','User-Agent':agent,...options.headers}});
  return {status:r.status,ok:r.ok,value:await r.json()};
}
function responseQuote(env,path,resource) {
  const assets=env.USDC_ATA_INITIALIZED==='true' ? ['USDC','USDT'] : ['USDT'];
  const memo=`${opMemo(path)}:${memoNonce()}`;
  return {x402Version:2,error:'Payment required',resource,accepts:Object.entries(SPONSORS).flatMap(([facilitator,feePayer])=>assets.map(asset=>({scheme:'exact',network:NETWORK,amount:amount(path),asset:ASSETS[asset].mint,payTo:WALLET,maxTimeoutSeconds:60,extra:{feePayer,memo,decimals:6,transactionVersions:[0], facilitator}})))};
}
export const challenge=(env,path,resource)=>responseQuote(env,path,resource);
export async function postedTransaction(txid, fetcher) {
  if(!signature(txid)) fail(402,'INVALID_SOLANA_SIGNATURE');
  let res;
  try { res=await upstream(RPC,{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getTransaction',params:[txid,{encoding:'jsonParsed',commitment:'finalized',maxSupportedTransactionVersion:0}]})},fetcher); }
  catch { fail(503,'SOLANA_RPC_UNAVAILABLE'); }
  if(!res.ok || res.value.error) fail(503,'SOLANA_RPC_UNAVAILABLE');
  const t=res.value.result;
  if(!t?.meta || t.meta.err!==null || t?.transaction?.signatures?.[0]!==txid || !Number.isSafeInteger(t.blockTime) || t.blockTime*1000>Date.now()+60_000 || t.blockTime*1000<Date.now()-86400_000) fail(402,'SOLANA_TRANSACTION_NOT_RECENT_AND_FINALIZED');
  return t;
}
const integer = x => typeof x==='string' && /^\d{1,20}$/.test(x) ? BigInt(x) : Number.isSafeInteger(x) && x>=0 ? BigInt(x) : 0n;
function validateTransfer(t, payer, asset, minimum, memo) {
  const msg=t.transaction.message, keys=msg.accountKeys, ixs=msg.instructions;
  const set=ixs.filter(i=>i.programId===MEMO);
  if(set.length!==1 || set[0].parsed!==memo || payer===WALLET || !keys.some(k=>k.pubkey===payer && k.signer===true)) fail(402,'WRONG_PAYMENT_MEMO_OR_PAYER');
  const cfg=ASSETS[asset];
  const dest=asset==='SOL' ? WALLET : cfg.ata;
  const ix=ixs.find(i=>{
    const p=i.parsed?.info;
    if(!p || p.destination!==dest) return false;
    if(asset==='SOL') return i.programId===SYS && i.parsed.type==='transfer' && p.source===payer && integer(p.lamports)>=minimum;
    if(i.programId!==SPL || p.authority!==payer) return false;
    if(i.parsed.type==='transferChecked') return p.mint===cfg.mint && p.tokenAmount?.decimals===6 && integer(p.tokenAmount.amount)>=minimum;
    // Solana Pay can produce an unchecked legacy transfer. The pinned ATA
    // and parsed pre/post mint, owner and decimals below still bind the asset.
    return i.parsed.type==='transfer' && integer(p.amount)>=minimum;
  });
  const index=keys.findIndex(k=>k.pubkey===dest);
  const token=(list)=>list?.find(x=>x.accountIndex===index && x.mint===cfg.mint && x.owner===WALLET && x.uiTokenAmount?.decimals===6);
  const p=asset==='SOL' ? undefined : token(t.meta.postTokenBalances), b=asset==='SOL'?undefined:token(t.meta.preTokenBalances);
  const net=asset==='SOL' ? integer(t.meta.postBalances?.[index])-integer(t.meta.preBalances?.[index]) : p && b ? integer(p.uiTokenAmount.amount)-integer(b.uiTokenAmount.amount) : 0n;
  if(!ix || index<0 || net<minimum) fail(402,'SOLANA_TRANSFER_MISMATCH');
}
async function payerProof(payer, proof, txid, claim) {
  if(!pubkey(payer)||!signature(proof)||!signature(txid)) fail(402,'SOLANA_PAYER_PROOF_REQUIRED');
  let verified=false;
  try { const key=await crypto.subtle.importKey('raw',fromBase58(payer),'Ed25519',false,['verify']); verified=await crypto.subtle.verify('Ed25519',key,fromBase58(proof),new TextEncoder().encode(`edge-ai-x402:v1\n${claim}\n${txid}`)); } catch {}
  if(!verified) fail(402,'SOLANA_PAYER_PROOF_REQUIRED');
}
// Independently bind the partially signed Solana message to this product before verify/settle.
function wireMessage(b64,memo,payer) {
  try {
    if(typeof b64!=='string' || b64.length>1700 || !/^[a-zA-Z0-9+/=_-]+$/.test(b64)) throw Error();
    const b=Uint8Array.from(decode64(b64),c=>c.charCodeAt(0)); let i=0;
    const take=n=>{if(n<0 || i+n>b.length) throw Error();const s=b.slice(i,i+n);i+=n;return s;};
    const byte=()=>take(1)[0];
    const vec=()=>{let n=0;for(let k=0;k<3;k++){const a=byte();n|=(a&127)<<(k*7);if(a<128){if(k>0&&a===0) throw Error();return n;}}throw Error();};
    const signatures=vec();if(signatures<2||signatures>16)throw Error();
    const sigs=take(signatures*64);if(sigs.slice(0,64).some(x=>x!==0)||!sigs.slice(64).some(x=>x!==0))throw Error();
    const start=i, version=b[i]&128;
    if(version && byte()!==128)throw Error();
    if(byte()!==signatures)throw Error();take(2);
    const count=vec(); if(count>64||count<signatures)throw Error();
    const keys=Array.from({length:count},()=>take(32));take(32);
    const equal=(a,b)=>a?.length===b.length && a.every((v,k)=>v===b[k]);
    if(!equal(keys[0],fromBase58(payer)))throw Error();
    const total=vec(); if(total>64)throw Error(); let found=0;
    for(let j=0;j<total;j++){
      const prog=byte();take(vec());const data=take(vec());
      // Requiring static program IDs keeps the pre-settlement scope check unambiguous.
      if(prog>=count) throw Error();
      if(equal(keys[prog],fromBase58(MEMO))) { if(new TextDecoder('utf-8',{fatal:true}).decode(data)!==memo)throw Error();found++; }
    }
    if(version) {const size=vec();if(size>16)throw Error();for(let j=0;j<size;j++){take(32);take(vec());take(vec());}}
    if(i!==b.length || found!==1) throw Error(); return b.slice(start);
  } catch { fail(402,'INVALID_WIRE_TRANSACTION_OR_MEMO'); }
}
export async function authorize(req,env,path,resource,fetcher,meta) {
  const key=req.headers.get('X-API-Key'), txid=req.headers.get('X-Solana-Tx'), header=req.headers.get('PAYMENT-SIGNATURE');
  const x=meta ?? header;
  const count=Number(key!==null)+Number(txid!==null)+Number(x!==null && x!==undefined);
  if(count!==1 || (meta!=null && header!==null)) fail(402,count?'AMBIGUOUS_PAYMENT':'PAYMENT_REQUIRED');
  if(key!==null) {
    if(!/^eai_live_[a-f0-9]{64}$/.test(key)) fail(402,'API_KEY_INVALID_OR_EXHAUSTED');
    const keyHash=await digest(key);
    await ledger(env,'check-key',{keyHash,credits:routeInfo(path).credits}); return {type:'api-key',keyHash};
  }
  if(txid!==null) {
    const payer=req.headers.get('X-Solana-Payer'), asset=req.headers.get('X-Solana-Asset')||'USDC';
    if(!Object.hasOwn(ASSETS,asset) || (asset==='USDC' && env.USDC_ATA_INITIALIZED!=='true')) fail(402,'UNSUPPORTED_PAYMENT_ASSET');
    await payerProof(payer,req.headers.get('X-Solana-Proof'),txid,`${routeInfo(path).name}:${asset}`);
    validateTransfer(await postedTransaction(txid,fetcher),payer,asset,BigInt(amount(path)),opMemo(path));
    return {type:'direct',signature:txid,payer,asset};
  }
  let pay=x;
  if(typeof x==='string') { try { if(x.length>12000) throw Error(); pay=decodeJson(x); } catch { fail(402,'INVALID_X402_PAYLOAD'); } }
  if(!record(pay)||pay.x402Version!==2||!record(pay.accepted)||pay.resource?.url!==resource.url) fail(402,'INVALID_X402_PAYLOAD');
  const a=pay.accepted;
  const fields=['scheme','network','amount','asset','payTo','maxTimeoutSeconds'];
  const selected=responseQuote(env,path,resource).accepts.find(r=>fields.every(k=>a[k]===r[k]) && a.extra?.feePayer===r.extra.feePayer);
  const memo=a.extra?.memo, prefix=opMemo(path)+':';
  if(!selected || typeof memo!=='string' || !memo.startsWith(prefix) || !/^[0-9a-f]{32}$/.test(memo.slice(prefix.length))) fail(402,'UNSUPPORTED_PAYMENT_REQUIREMENT');
  const requirement={...selected,extra:{...selected.extra,memo}};
  const fingerprint=await digest(wireMessage(pay.payload?.transaction,requirement.extra.memo,requirement.extra.feePayer));
  const facilitator=FACILITATORS[requirement.extra.facilitator];
  const body=JSON.stringify({x402Version:2,paymentPayload:{x402Version:2,resource,accepted:requirement,payload:{transaction:btoa(decode64(pay.payload.transaction))},...(record(pay.extensions?.bazaar)?{extensions:{bazaar:pay.extensions.bazaar}}:{})},paymentRequirements:requirement});
  let verify; try {verify=await upstream(facilitator+'/verify',{method:'POST',body},fetcher);} catch {fail(503,'FACILITATOR_UNAVAILABLE');}
  if(verify.status>=500 || verify.status===429) fail(503,'FACILITATOR_UNAVAILABLE');
  if(!verify.ok||verify.value.isValid!==true) fail(402,'X402_VERIFICATION_FAILED');
  return {type:'x402',fingerprint,facilitator,body};
}
export async function commit(env,ctx,path,payment,units,fetcher) {
  const credits=routeInfo(path).credits;
  if(payment.type==='api-key') {
    const {keyRecord}=await ledger(env,'debit-key',{keyHash:payment.keyHash,credits,units});
    mirror(env,ctx,'EDGE_AI_API_KEYS_KV','key:'+payment.keyHash,keyRecord);
    return {method:'api-key',creditsRemaining:keyRecord.credits};
  }
  if(payment.type==='direct') {
    await ledger(env,'direct',{signature:payment.signature,units});
    const receipt={method:'solana-direct',network:NETWORK,transaction:payment.signature,payer:payment.payer,asset:payment.asset};
    mirror(env,ctx,'EDGE_AI_PAYMENT_REPLAY_KV','tx:'+payment.signature,receipt); return receipt;
  }
  await ledger(env,'reserve-x402',{fingerprint:payment.fingerprint,units});
  let settle; try {settle=await upstream(payment.facilitator+'/settle',{method:'POST',body:payment.body},fetcher,25000);} catch {fail(503,'X402_SETTLEMENT_UNCERTAIN');}
  const s=settle.value;
  if(!settle.ok || s.success!==true || s.network!==NETWORK || !signature(s.transaction)) fail(503,'X402_SETTLEMENT_NOT_CONFIRMED');
  await ledger(env,'finish-x402',{fingerprint:payment.fingerprint,signature:s.transaction});
  const receipt={success:true,transaction:s.transaction,network:NETWORK,...(pubkey(s.payer)?{payer:s.payer}:{})};
  mirror(env,ctx,'EDGE_AI_PAYMENT_REPLAY_KV','tx:'+s.transaction,receipt);
  return receipt;
}
async function lamports(usd, timestamp, fetcher) {
  // The most recent complete minute before the payment. Fail closed if that
  // exact candle is missing, and round the lower price down before conversion.
  const bucket=Math.floor(timestamp/60)*60-60;
  const u=new URL('https://api.exchange.coinbase.com/products/SOL-USD/candles');
  u.search=new URLSearchParams({granularity:'60',start:new Date(bucket*1000).toISOString(),end:new Date((bucket+60)*1000).toISOString()});
  let res;
  try {res=await upstream(u.href,{},fetcher);} catch {fail(503,'SOL_PRICE_UNAVAILABLE');}
  const candle=Array.isArray(res.value)?res.value.find(c=>Array.isArray(c)&&c[0]===bucket):null;
  const low=candle?.[1];
  if(!res.ok||!Number.isFinite(low)||low<=0.01||low>100000) fail(503,'SOL_PRICE_UNAVAILABLE');
  const conservative=BigInt(Math.floor(low*10000));
  const n=BigInt(usd)*10_000_000_000_000n;
  return (n+conservative-1n)/conservative;
}
export async function redeem(env,ctx,d,fetcher) {
  const {packId,asset,transaction,payer,proof}=d;
  if(!Object.hasOwn(PACKS,packId) || !(asset==='SOL' || Object.hasOwn(ASSETS,asset))) fail(400,'INVALID_PACK_OR_ASSET');
  if(asset==='USDC' && env.USDC_ATA_INITIALIZED!=='true') fail(503,'USDC_UNAVAILABLE');
  const pack=PACKS[packId];
  await payerProof(payer,proof,transaction,`redeem:${packId}:${asset}`);
  const t=await postedTransaction(transaction,fetcher);
  const minimum=asset==='SOL'?await lamports(pack.usd,t.blockTime,fetcher):BigInt(pack.usd)*1_000_000n;
  validateTransfer(t,payer,asset,minimum,paymentMemo('redeem:'+packId));
  const apiKey='eai_live_'+Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
  const keyHash=await digest(apiKey);
  const {keyRecord}=await ledger(env,'redeem',{keyHash,signature:transaction,packId,credits:pack.credits});
  mirror(env,ctx,'EDGE_AI_API_KEYS_KV','key:'+keyHash,keyRecord);
  mirror(env,ctx,'EDGE_AI_PAYMENT_REPLAY_KV','tx:'+transaction,{packId});
  return {apiKey,packId,credits:keyRecord.credits,expiresAt:new Date(keyRecord.expiresAt).toISOString()};
}
