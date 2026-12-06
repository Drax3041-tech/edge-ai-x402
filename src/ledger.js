import {bodyJson, fail, json, Problem} from './common.js';

// A single authority serializes budget, payment and credit state. KV is a mirror only.
export class EdgeLedger {
  constructor(ctx, env) { this.store=ctx.storage; this.env=env; }
  async fetch(req) {
    try {
      const op=new URL(req.url).pathname.slice(1), d=await bodyJson(req);
      const now=Date.now(), day=new Date(now).toISOString().slice(0,10), daily=`neurons:${day}`;
      const outcome=await this.store.transaction(async tx => {
        const key=d.keyHash ? `key:${d.keyHash}` : null;
        const payment=d.signature ? `tx:${d.signature}` : null;
        const authz=d.fingerprint ? `wire:${d.fingerprint}` : null;
        const guard=d.units>0;
        let updated;
        if (guard) {
          // Keep the hard ceiling even if a configuration typo increases it.
          const cap=Number(this.env.DAILY_NEURON_CAP);
          if(!Number.isSafeInteger(cap) || cap<1 || cap>8500 || !Number.isSafeInteger(d.units)) fail(503,'INVALID_BUDGET_CONFIGURATION');
          const counter=await tx.get(daily) ?? 0;
          if(!Number.isSafeInteger(counter) || counter<0 || counter+d.units>cap) fail(503,'DAILY_FREE_TIER_CAP_REACHED');
          updated=counter+d.units;
        }
        let result={};
        const use=async () => {
          if(await tx.get(payment)) fail(409,'PAYMENT_REPLAY_DETECTED');
          await tx.put(payment,now);
        };
        switch(op) {
          case 'check-key': {
            const k=await tx.get(key);
            if(!k || k.expiresAt<=now || k.credits<d.credits) fail(402,'API_KEY_INVALID_OR_EXHAUSTED');
            break;
          }
          case 'debit-key': {
            const k=await tx.get(key);
            if(!k || k.expiresAt<=now || k.credits<d.credits) fail(402,'API_KEY_INVALID_OR_EXHAUSTED');
            k.credits-=d.credits; await tx.put(key,k); result.keyRecord=k; break;
          }
          case 'reserve-x402': {
            if(await tx.get(authz)) fail(409,'PAYMENT_REPLAY_DETECTED');
            // No retries after an uncertain settle; an operator can reconcile by signature.
            await tx.put(authz,{state:'reserved',now}); break;
          }
          case 'finish-x402': {
            if((await tx.get(authz))?.state!=='reserved') fail(409,'PAYMENT_REPLAY_DETECTED');
            await use(); await tx.put(authz,{state:'settled',now,signature:d.signature}); break;
          }
          case 'direct': await use(); break;
          case 'redeem': {
            if(await tx.get(key)) fail(503,'KEY_COLLISION');
            await use();
            result.keyRecord={credits:d.credits,packId:d.packId,expiresAt:now+30*86400000};
            await tx.put(key,result.keyRecord); break;
          }
          default: fail(404,'UNKNOWN_LEDGER_OPERATION');
        }
        if(guard) {
          await tx.put(daily,updated);
        }
        return result;
      });
      if(d.units>0) {
        try { if(await this.store.getAlarm()===null) await this.store.setAlarm(now+1500); } catch { /* KV mirror unavailable; never unwind authorized accounting. */ }
      }
      return json(outcome);
    } catch(e) { return e instanceof Problem ? json({code:e.code},e.status) : json({code:'LEDGER_UNAVAILABLE'},503); }
  }
  async alarm() {
    const kv=this.env.EDGE_AI_CACHE_KV;
    if(!kv) return;
    // A serialized/coalesced mirror. Never read KV to make admission decisions.
    const now=Date.now();
    for(const t of [now-86400000,now]) {
      const key='neurons:'+new Date(t).toISOString().slice(0,10);
      const n=await this.store.get(key), sent=await this.store.get('mirror:'+key);
      if(n!==undefined && n!==sent) { await kv.put(key,String(n),{expirationTtl:604800}); await this.store.put('mirror:'+key,n); }
    }
  }
}
