import { useEffect, useState } from 'react';
import { Check, ExternalLink, ShieldCheck } from 'lucide-react';
import { accountData, assertGeneration } from '../accountSession';

type Offer = {
  mode: 'off' | 'test';
  status: 'off' | 'available' | 'pending' | 'active' | 'attention';
  plan: null | {amount: number; currency: string; interval: 'month' | 'year'};
  canManage: boolean;
};

export function Membership({generation}: {generation?: number}) {
  const [offer, setOffer] = useState<Offer|null>(null);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const preview = generation === undefined;
  useEffect(()=>{
    if (generation === undefined) return;
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),10000);
    let alive = true;
    setError(false);
    setOffer(null);
    void accountData<{billing: Offer}>({action:'billing_status'},controller.signal).then(({billing})=>{
      assertGeneration(generation);
      if (alive && (billing?.mode === 'off' || billing?.mode === 'test')) setOffer(billing);
      else if (alive) setError(true);
    }).catch(()=>{ if (alive) setError(true); }).finally(()=>clearTimeout(timer));
    return ()=>{alive=false; controller.abort(); clearTimeout(timer);};
  },[generation,retry]);

  const launch = async (manage:boolean)=>{
    if (leaving || generation===undefined || offer?.mode!=='test') return;
    setLeaving(true);
    try {
      assertGeneration(generation);
      const result = await accountData<{url:string}>({action:manage?'billing_portal':'billing_checkout', confirmed:true});
      assertGeneration(generation);
      const url = new URL(result.url);
      if (url.origin!==(manage ? 'https://billing.stripe.com' : 'https://checkout.stripe.com') || url.username || url.password) throw Error();
      window.location.assign(url.href);
    } catch { setError(true); setLeaving(false); }
  };
  const plan = offer?.plan;
  return <div className="gs-access">
    <ShieldCheck size={44}/>
    <h3>{preview ? 'Preview only' : 'Your pilot access'}</h3>
    <p>{preview ? 'Explore the full setup here. Saving your answers takes an invited Cupcake account.' :
      'You can use your invitation without adding a payment method.'}</p>
    <ul>{['Personal coaching preferences','Food photos and messages','Your private Today view'].map(t=>
      <li key={t}><Check size={19}/>{t}</li>)}</ul>
    {!preview && !error && !offer && <p role="status">Checking account access…</p>}
    {error ? <p role="alert">Billing is unavailable. You can continue. <button className="gs-link" onClick={()=>setRetry(r=>r+1)}>Try again</button></p>
      : offer?.mode==='test' && <div className="gs-offer">
        <strong>Stripe test mode · No real charges</strong>
        <p>{offer.status==='active' ? 'Test subscription active' : offer.status==='pending' ? 'Awaiting confirmation' :
          offer.status==='attention' ? 'Review your test subscription' : 'Test checkout'}</p>
        {plan && (offer.status==='available' || offer.status==='pending') &&
          <button disabled={leaving} className="gs-link" onClick={()=>void launch(false)}>{offer.status==='pending'?'Resume test checkout':'Test checkout'} · {new Intl.NumberFormat('en-US',
            {style:'currency',currency:plan.currency}).format(plan.amount)} / {plan.interval} <ExternalLink size={16}/></button>}
        {offer.canManage && <button className="gs-link" disabled={leaving} onClick={()=>void launch(true)}>Manage in Stripe <ExternalLink size={16}/></button>}
        {offer.status==='pending' && <button className="gs-link" onClick={()=>setRetry(r=>r+1)}>Check again</button>}
      </div>}
  </div>;
}
