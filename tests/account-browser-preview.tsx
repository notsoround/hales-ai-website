import { dailyGoalReply } from './daily-goal-fixture.mjs';
/* eslint-disable react-refresh/only-export-components -- Development-only root fixture, not a refresh boundary. */
import { createRoot } from 'react-dom/client';
import { StrictMode } from 'react';
import App from '../src/App';
import { libraryRequest } from '../src/components/cupcake/library';
import { personalNamespace, personalStorage, captureStorageScope } from '../src/components/cupcake/personalStorage';
import { drafts, putDraft, putChunk, draftBlob } from '../src/components/cupcake/storage';
import { readTalks, saveTalk } from '../src/components/cupcake/voiceHistory';
import { TalkCheckpointRecovery, talkDeviceStorage } from '../src/components/cupcake/talkCheckpoints';
import { receivedAnswers, rememberAnswer, pendingBegin, rememberBegin, readChatStorage } from '../src/components/cupcake/quickChatRecovery';
import { TALK_SEED_KEY } from '../src/components/cupcake/dashboardModel';
import { pendingReset, savePendingReset } from '../src/components/cupcake/quickResetRecovery';
import { keepPendingOutcome, readPendingOutcome } from '../src/components/cupcake/personalOutcomeDraft';
import { ACCOUNT_SESSIONS } from '../src/components/cupcake/accountMode';
import { accountCoachPhoto } from '../src/components/cupcake/accountSession';
import { feedRequest } from '../src/components/cupcake/feedApi';
import '../src/index.css';
import { RICH, richData } from './account-rich-data';

if (!import.meta.env.DEV || !ACCOUNT_SESSIONS) throw Error('Synthetic account preview requires a local opt-in test build.');
const A = {account_id:'acc_synthetic_a',email:'a@example.invalid',name:'Synthetic A'};
const B = {account_id:'acc_synthetic_b',email:'b@example.invalid',name:(window as Window & {syntheticDisplayName?:string}).syntheticDisplayName || 'Synthetic B'};
const SERVER = 'synthetic-account-server';
const nativeFetch = window.fetch.bind(window);
const fixture = {
  requests: [] as {route:string;body:Record<string,unknown>;headers:Record<string,string>;credentials?:RequestCredentials}[],
  blocked: [] as string[], legacyReads:0, micRequests:0, tracksStopped:0, recorderStops:0,
  delay:false, release:()=>{}, wrongEcho:false, failLogout:false, failSignIn:false,
  serverOwner:(owner:string|null)=>{if(owner)localStorage.setItem(SERVER,owner);else localStorage.removeItem(SERVER);},
  async seed(label:string) {
    const local=personalStorage('localStorage'), tab=personalStorage('sessionStorage');
    local.setItem('synthetic-sentinel',label);tab.setItem('synthetic-sentinel',label);
    savePendingReset({id:'00000000-0000-4000-8000-000000000001',message:label,mode:'tip'});
    const id='00000000-0000-4000-8000-000000000002';keepPendingOutcome(tab,{action:'outcome_record',id,date:'2026-11-05',title:label,outcome:'win',note:'Synthetic',source:{type:'owner-request',reference:'cupcake-web:'+id,description:'Explicit synthetic test request'},metrics:{}});
    const talk={id:'talk-'+label,title:label,startedAt:'2026-11-05T12:00:00Z',endedAt:'2026-11-05T12:01:00Z',lines:[{role:'You' as const,text:label}]};
    tab.setItem(TALK_SEED_KEY,JSON.stringify(talk));saveTalk(talk);const recovery=new TalkCheckpointRecovery(talkDeviceStorage(),async()=>{throw Error('No checkpoint transport');});recovery.create(talk.id,talk.startedAt);recovery.capture(talk.id,talk.lines);
    rememberAnswer({threadId:'thread-'+label,turnId:'turn-'+label,attemptId:'attempt-'+label,response:{ok:true,reply:label,model:'synthetic'}});
    rememberBegin({threadId:'pending',turnId:'turn',text:label,parentTurnId:null});
    await putDraft({id:'draft-'+label,title:label,startedAt:1,mime:'audio/webm',complete:true,blob:new Blob([label])});
    return personalNamespace();
  },
  async caches() {return {namespace:personalNamespace(),local:personalStorage('localStorage').getItem('synthetic-sentinel'),tab:personalStorage('sessionStorage').getItem('synthetic-sentinel'),
    seed:personalStorage('sessionStorage').getItem(TALK_SEED_KEY),reset:pendingReset(),outcome:readPendingOutcome(personalStorage('sessionStorage')).pending,talks:readTalks(),checkpoints:new TalkCheckpointRecovery(talkDeviceStorage(),async()=>{throw Error('No transport');}).talks(),
    answers:receivedAnswers(),pending:pendingBegin('pending'),drafts:await drafts(),chat:readChatStorage('cupcake-quick-chat-draft')};},
  request:libraryRequest,
  photo:accountCoachPhoto,
  feed:feedRequest,
  heldStore:null as Storage|null,heldScope:null as ReturnType<typeof captureStorageScope>|null,
  holdScope(){this.heldStore=personalStorage('localStorage');this.heldScope=captureStorageScope();},
  async staleWrite(){let rejected=0;try{this.heldStore!.setItem('late-secret','late A');}catch{rejected++;}try{await putChunk('late-A',0,new Blob(['A']),this.heldScope!);}catch{rejected++;}try{await draftBlob({id:'A',title:'A',startedAt:1,mime:'audio/webm',complete:true,blob:new Blob(['A']),storageScope:this.heldScope!.namespace});}catch{rejected++;}return rejected;},
};
(window as unknown as {accountFixture:typeof fixture}).accountFixture=fixture;
if(!sessionStorage.getItem('synthetic-legacy-seeded')) {
  localStorage.setItem('cupcake-private-access','synthetic-legacy-key');sessionStorage.setItem('cupcake-private-access','synthetic-legacy-key');
  localStorage.setItem('cupcake-assistant-appearance-v1',JSON.stringify({appearance:'rose',persona:'matthieu',name:'LEGACY PRIVATE NAME'}));
  sessionStorage.setItem('cupcake-quick-chat-draft','LEGACY PRIVATE DRAFT');
  localStorage.setItem('cupcake-talk-history-v1',JSON.stringify([{id:'legacy',title:'LEGACY PRIVATE TALK',lines:[]} ]));
  await new Promise<void>((resolve,reject)=>{const open=indexedDB.open('cupcake-recorder',1);open.onupgradeneeded=()=>{open.result.createObjectStore('drafts',{keyPath:'id'});open.result.createObjectStore('chunks',{keyPath:'id'});};open.onsuccess=()=>{const db=open.result,tx=db.transaction('drafts','readwrite');tx.objectStore('drafts').put({id:'legacy',title:'LEGACY PRIVATE RECORDING',startedAt:1,mime:'audio/webm',complete:true,blob:new Blob(['legacy'])});tx.oncomplete=()=>{db.close();resolve();};};open.onerror=()=>reject(open.error);});
  sessionStorage.setItem('synthetic-legacy-seeded','1');
}
const getItem=Storage.prototype.getItem;
Storage.prototype.getItem=function(key:string){if(key==='cupcake-private-access'){fixture.legacyReads++;throw Error('An account build must never read an owner key');}return getItem.call(this,key);};
window.fetch=async(input,init)=>{
  const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.href);
  if(url.origin===location.origin)return nativeFetch(input,init);
  if(!url.href.startsWith('https://automate.hales.ai/api/account/')){fixture.blocked.push(url.href);throw Error('External networking forbidden by synthetic fixture');}
  const route=url.pathname.split('/api/account/')[1],body=JSON.parse(String(init?.body||'{}'));
  const headers=Object.fromEntries(new Headers(init?.headers));fixture.requests.push({route,body,headers,credentials:init?.credentials});
  const response=(status:number,value:object)=>Response.json(value,{status});
  const current=()=>localStorage.getItem(SERVER)==='acc_synthetic_a'?A:localStorage.getItem(SERVER)==='acc_synthetic_b'?B:null;
  if(route.startsWith('invitations/')||route.startsWith('sharing/')) {
    const owner=current();
    const remote=(window as unknown as {syntheticInvitationServer?:(owner:string|null,route:string,body:Record<string,unknown>)=>Promise<{status:number;value:Record<string,unknown>}>}).syntheticInvitationServer;
    if(!remote)throw Error('No synthetic invitation server for '+route);
    const result=await remote(owner?.account_id||null,route,body);
    return response(result.status,{...result.value,...(route==='invitations/accept'||route.startsWith('sharing/')?{identity:owner}:{})});
  }
  if(route.startsWith('privacy/delete/')) {
    const owner=current();
    if(init?.method!=='POST'||init.credentials!==(owner?'include':'omit')||headers['x-cupcake-request']!=='account'
      ||init.redirect!=='error'||init.cache!=='no-store')throw Error('Unexpected deletion transport');
    if(headers['x-cupcake-account-context']!==owner?.account_id)return response(409,{ok:false,error:'account_context_changed'});
    if(!owner&&route!=='privacy/delete/status')return response(401,{ok:false,error:'unauthenticated'});
    const remote=(window as unknown as {syntheticDeletionServer?:(owner:string|null,route:string,body:Record<string,unknown>)=>Promise<{status:number;value:Record<string,unknown>;closeOwner?:boolean;dropResponse?:boolean}>}).syntheticDeletionServer;
    if(!remote)throw Error('No synthetic deletion server');
    const stored=owner?JSON.parse(localStorage.getItem('cupcake-account-deletion-v1:'+encodeURIComponent(owner.account_id))||'null'):null;
    if(owner&&!route.startsWith('privacy/delete/manual/')&&(stored?.request_id!==body.request_id||stored?.receipt_token!==body.receipt_token))throw Error('Receipt missing');
    const result=await remote(owner?.account_id||null,route,body);
    if(result.closeOwner&&current()?.account_id===owner?.account_id)fixture.serverOwner(null);
    if(result.dropResponse)throw TypeError('Synthetic response interrupted');
    return response(result.status,result.value);
  }
  if(route.startsWith('privacy/close/')) {
    const owner=current(), status=route==='privacy/close/status';
    if(owner&&headers['x-cupcake-account-context']!==owner.account_id)return response(409,{ok:false,error:'account_context_changed'});
    if(!status&&!owner)return response(401,{ok:false,error:'unauthenticated'});
    const remote=(window as unknown as {syntheticClosureServer?:(owner:string|null,route:string,body:Record<string,unknown>)=>Promise<{status:number;value:Record<string,unknown>;closeOwner?:boolean;dropResponse?:boolean}>}).syntheticClosureServer;
    if(!remote)throw Error('No synthetic closure server');
    const stored=owner?JSON.parse(localStorage.getItem('cupcake-account-closure-v1:'+encodeURIComponent(owner.account_id))||'null'):null;
    if(!status&&(stored?.request_id!==body.request_id||stored?.receipt_token!==body.receipt_token))throw Error('Synthetic closure intent was not saved before sending');
    const result=await remote(owner?.account_id||null,route,body);
    if(result.closeOwner&&current()?.account_id===owner?.account_id)fixture.serverOwner(null);
    if(result.dropResponse)throw TypeError('Synthetic response lost after server commit');
    return response(result.status,result.value);
  }
  if(['password','recovery/issue','sign-out-all','sign-out'].includes(route)&&headers['x-cupcake-account-context']&&headers['x-cupcake-account-context']!==current()?.account_id)return response(409,{ok:false,error:'account_context_changed'});
  if(route==='sign-in'){const owner=body.email===A.email?A:body.email===B.email?B:null;if(!owner||body.password!=='Synthetic password 123!')return response(401,{ok:false});if(fixture.failSignIn){fixture.failSignIn=false;return response(503,{ok:false,error:'synthetic_sign_in_unavailable'});}fixture.serverOwner(owner.account_id);return response(200,{ok:true,identity:owner});}
  if(route==='recovery/redeem'){fixture.serverOwner(null);return response(200,{ok:true});}
  if(route.startsWith('sign-out')){if(fixture.failLogout)return response(503,{ok:false});fixture.serverOwner(null);return response(200,{ok:true});}
  const owner=current();if(!owner)return response(401,{ok:false,error:'unauthenticated'});
  if(route==='reply-report'||route.startsWith('voice/')) {
    if(init?.method!=='POST'||init.credentials!=='include'||headers['x-cupcake-request']!=='account')return response(403,{ok:false,error:'synthetic_account_transport_required'});
    if(headers['x-cupcake-account-context']!==owner.account_id)return response(409,{ok:false,error:'account_context_changed'});
    type Remote=(owner:string,route:string,body:Record<string,unknown>)=>Promise<{status:number;value:Record<string,unknown>}>;
    const endpoints=window as unknown as {syntheticReplyReportServer?:Remote;syntheticVoiceServer?:Remote};
    const remote=route==='reply-report'?endpoints.syntheticReplyReportServer:endpoints.syntheticVoiceServer;
    if (!remote && (route === 'voice/config' || route === 'voice/list') && Object.keys(body).length === 0) {
      const value = route === 'voice/config' ? {available:false,maxSeconds:60,reservedMicros:200000} : {sessions:[]};
      return response(200,{ok:true,identity:fixture.wrongEcho?(owner===A?B:A):owner,...value});
    }
    if(!remote)throw Error('No synthetic server for '+route);
    const result=await remote(owner.account_id,route,body);
    return response(result.status,{...result.value,identity:fixture.wrongEcho?(owner===A?B:A):owner});
  }
  if(route.startsWith('exports/')) {
    if(headers['x-cupcake-account-context']!==owner.account_id)return response(409,{ok:false,error:'account_context_changed'});
    const remote=(window as unknown as {syntheticExportBundleServer?:(owner:string,route:string,body:Record<string,unknown>)=>Promise<{status:number;value?:Record<string,unknown>;bytes?:number[];headers?:Record<string,string>;dropResponse?:boolean;delayBody?:boolean}>}).syntheticExportBundleServer;
    if(!remote)return response(503,{ok:false,error:'account_export_not_ready'});
    if(route==='exports/prepare') {
      const intent=JSON.parse(sessionStorage.getItem('cupcake-account-export-intent-v1:'+encodeURIComponent(owner.account_id))||'null');
      if(intent?.request_id!==body.request_id||JSON.stringify(intent?.sections)!==JSON.stringify(body.sections)||(intent?.include_originals===true)!==(body.include_originals===true))throw Error('Export intent was not saved before preparation');
    }
    const result=await remote(owner.account_id,route,body);
    if(result.dropResponse)throw TypeError('Synthetic preparation response lost after server commit');
    if(result.bytes) {
      const bytes=new Uint8Array(result.bytes);
      if(result.delayBody) {
        let delivered=false;
        return new Response(new ReadableStream({async pull(stream){if(!delivered){stream.enqueue(bytes.slice(0,32));delivered=true;await new Promise(resolve=>setTimeout(resolve,500));}else{stream.enqueue(bytes.slice(32));stream.close();}}}),{status:result.status,headers:result.headers});
      }
      return new Response(bytes,{status:result.status,headers:result.headers});
    }
    return response(result.status,{...result.value,identity:fixture.wrongEcho?(owner===A?B:A):owner});
  }
  if(route.startsWith('coach/')) {
    if(headers['x-cupcake-account-context']!==owner.account_id)return response(409,{ok:false,error:'account_context_changed'});
    const remote=(window as unknown as {syntheticCoachServer?:(owner:string,route:string,body:Record<string,unknown>,query:string)=>Promise<{status:number;value?:Record<string,unknown>;bytes?:number[];echo?:string}>}).syntheticCoachServer;
    if(!remote)throw Error('No synthetic coach server for '+route);
    const result=await remote(owner.account_id,route,body,url.search);
    return result.bytes?new Response(new Uint8Array(result.bytes),{status:result.status,headers:{'Content-Type':'image/png','X-Cupcake-Account-Context':result.echo||owner.account_id}}):response(result.status,{...result.value,identity:owner});
  }
  if(route==='session')return response(200,{ok:true,identity:owner});
  if(route==='recovery/issue')return response(200,{ok:true,recovery_code:'synthetic-one-time-recovery'});
  if(route==='password'){fixture.serverOwner(null);return response(200,{ok:true});}
  if(route.startsWith('health/') || route==='native/health/sync' || route==='native/installations/list') {
    if(headers['x-cupcake-account-context']!==owner.account_id)return response(409,{ok:false,error:'account_context_changed'});
    const remote=(window as unknown as {syntheticHealthServer?:(owner:string,route:string,body:Record<string,unknown>)=>Promise<{status:number;value:Record<string,unknown>}>}).syntheticHealthServer;
    if(!remote)throw Error('No synthetic health server for '+route);
    const result=await remote(owner.account_id,route,body);
    return response(result.status,{...result.value,identity:fixture.wrongEcho?(owner===A?B:A):owner});
  }
  if(route==='food/photo/analyze') {
    const upload = (window as unknown as {syntheticMealUpload?: (input:Record<string,unknown>)=>object}).syntheticMealUpload;
    if (!upload || headers['x-cupcake-account-context']!==owner.account_id) throw Error('Unexpected synthetic photo upload');
    return response(200,{ok:true,identity:owner,...upload(body)});
  }
  if(route!=='data')throw Error('Unknown synthetic account route '+route);
  if(headers['x-cupcake-account-context']!==owner.account_id)return response(409,{ok:false,error:'account_context_changed'});
  if(fixture.delay&&body.action==='fetch'&&body.id==='deferred-test')await new Promise<void>(resolve=>{fixture.release=resolve;});
  const identity=fixture.wrongEcho?(owner===A?B:A):owner;
  const ok=(value:object)=>response(200,{ok:true,...value,identity});
  if (body.action === 'talk_meal_list' || body.action === 'talk_meal_answer') {
    const remote = (window as unknown as { syntheticTalkMeal?: (owner: string, body: Record<string, unknown>) => Promise<object> }).syntheticTalkMeal;
    if (remote) return ok(await remote(owner.account_id, body));
    if (body.action === 'talk_meal_list') return ok({ meals: [] });
    throw Error('Unexpected Talk meal write');
  }
  if(body.action==='steps_list'){
    const remote=(window as unknown as {syntheticStepsServer?:(owner:string,body:Record<string,unknown>)=>object}).syntheticStepsServer;
    if(remote) return ok(remote(owner.account_id,body));
  }
  if(body.action==='notifications_summary'){
    const remote=(window as unknown as {syntheticTalkBell?:(owner:string)=>Promise<object>}).syntheticTalkBell;
    if(remote) return ok(await remote(owner.account_id));
  }
  if(body.action==='daily_commitment_get' || body.action==='daily_commitment_save') {
    const remote=(window as unknown as {syntheticGoalServer?:(owner:string,input:Record<string,unknown>)=>Promise<{status:number;value:Record<string,unknown>}>}).syntheticGoalServer;
    const result=remote ? await remote(owner.account_id,body) : dailyGoalReply(localStorage,owner.account_id,body);
    return response(result.status,{...result.value,identity});
  }
  if (typeof body.action==='string' && body.action.startsWith('phone_proof_')) {
    if (init?.redirect!=='error' || headers['x-cupcake-account-context']!==owner.account_id) throw Error('Unsafe verification request');
    const remote=(window as unknown as {syntheticProofServer?:(owner:string,input:Record<string,unknown>)=>Promise<{status:number;value:object}>}).syntheticProofServer;
    if (!remote) return ok({phoneProof:{available:false}});
    const result=await remote(owner.account_id,body);
    return response(result.status,{...result.value,identity});
  }
  if (typeof body.action==='string' && (body.action.startsWith('phone_contact_') || body.action==='phone_call_consent')) {
    const remote=(window as unknown as {syntheticPhoneServer?:(owner:string,input:Record<string,unknown>)=>Promise<{status:number;value:object}>}).syntheticPhoneServer;
    if (!remote) return response(503,{ok:false,error:'phone_contact_unavailable',identity});
    const result=await remote(owner.account_id,body);
    return response(result.status,{...result.value,identity});
  }
  if(body.action==='account_self_export') {
    const remote=(window as unknown as {syntheticExportServer?:(owner:string,body:Record<string,unknown>)=>Promise<{status:number;value:Record<string,unknown>}>}).syntheticExportServer;
    if(!remote)throw Error('No synthetic export server');
    const result=await remote(owner.account_id,body);return response(result.status,{...result.value,identity});
  }
  if(typeof body.action==='string'&&body.action.startsWith('quick_chat_')) {
    const remote=(window as unknown as {syntheticQuickChatServer?:(owner:string,body:Record<string,unknown>)=>Promise<{status:number;value:Record<string,unknown>}>}).syntheticQuickChatServer;
    if(remote){const result=await remote(owner.account_id,body);return response(result.status,{...result.value,identity});}
    if(body.action==='quick_chat_list')return ok({threads:[]});
    return response(503,{ok:false,error:'account_action_not_ready',identity});
  }
  const receiptNavigation = (window as unknown as {syntheticReceiptNavigation?: (owner:string,body:Record<string,unknown>)=>object|undefined}).syntheticReceiptNavigation;
  if (receiptNavigation) { const result=await receiptNavigation(owner.account_id,body); if(result)return ok(result); }
  if (['intake_get','intake_save','outcome_record','outcome_get'].includes(body.action)) {
    const remote = (window as unknown as {syntheticFirstVisit?:(owner:string,body:Record<string,unknown>)=>Promise<{status:number;value:Record<string,unknown>}>}).syntheticFirstVisit;
    if (remote) {
      const result=await remote(owner.account_id,body);
      return response(result.status,{...result.value,identity});
    }
  }
  if (body.action === 'intake_get') return response(503,{ok:false,error:'account_action_not_ready',identity});
  if(RICH){const rich=richData(String(body.action), String(body.date || ''));if(rich)return ok(rich);}
  if(['feed_get','outcome_list','exercise_list','exercise_log','exercise_delete'].includes(body.action)) {
    const remote=(window as unknown as {syntheticFeedServer?:(owner:string,body:Record<string,unknown>)=>Promise<{status:number;value:Record<string,unknown>}>}).syntheticFeedServer;
    if(remote){const result=await remote(owner.account_id,body);return response(result.status,{...result.value,identity});}
    if(body.action==='feed_get')return ok({items:[],nextCursor:null,totals:{calories:null,spendUsd:null},daily:[],personalOutcomes:null,
      outcomes:{wins:null,losses:null,missed:null,unscored:null,interventions:null},coverage:{start:body.start||'1970-01-01',end:body.end||'2026-11-06',source:'owned-local-ledgers',complete:false,localComplete:false,notes:['Saved local evidence only. External feeds are unavailable in this synthetic preview.']}});
  }
  if(['persona_get','persona_save'].includes(body.action)) {
    // A test may provide a shared in-memory server across separate browser
    // contexts. The ordinary boundary fixture keeps its simulated server local.
    const remote=(window as unknown as {syntheticPersonaServer?:(owner:string,body:Record<string,unknown>)=>Promise<{status:number;value:Record<string,unknown>}>}).syntheticPersonaServer;
    if(remote){const result=await remote(owner.account_id,body);return response(result.status,{...result.value,identity});}
    const key='synthetic-persona-server:'+owner.account_id;
    const current=JSON.parse(localStorage.getItem(key)||'null')||{preferences:{appearance:'caribbean',persona:'cupcake',name:'Cupcake'},revision:0,updated:null,saved:false};
    if(body.action==='persona_save') {
      if(body.revision!==current.revision)return response(409,{ok:false,error:'persona_conflict',identity});
      const next={preferences:body.preferences,revision:current.revision+1,updated:1,saved:true};localStorage.setItem(key,JSON.stringify(next));return ok(next);
    }
    return ok(current);
  }
  if(body.action==='list')return ok({documents:[{id:'doc-'+owner.account_id,title:owner.name+' private document',createdAt:'2026-11-05T12:00:00Z',kind:'note',status:'ready',text:owner.name+' source text'}],projects:[],browseTotal:1,libraryTotal:1,hasMore:false,nextCursor:null});
  if(body.action==='fetch')return ok({document:{id:String(body.id),title:owner.name+' delayed original',kind:'note',status:'ready',text:owner.name+' private source'}});
  if(body.action==='weight_add'){
    const remote=(window as unknown as {syntheticWeighIn?:(body:Record<string,unknown>)=>Promise<object>}).syntheticWeighIn;
    if(remote)return ok(await remote(body));
  }
  if(body.action==='weight_list')return ok({measurements:[],latestMeasurement:null,total:0,nextCursor:null,coverage:{}});
  if(body.action==='body_headline_get')return ok({body:{weight:null,weight_others:[],body_fat:null,body_fat_others:[]}});
  if(body.action==='food_history')return ok({meals:[],total:0,nextCursor:null,pendingCount:0,undatedLoggedCount:0});
  if(body.action==='food_settings_get')return ok({settings:{calorieTarget:null,expenditureEstimate:null,effectiveFrom:null,versions:[]}});
  if(body.action==='food_list')return ok({meals:[]});
  if(body.action==='body_assessment_get')return ok({table:null,history:[],columns:[],all_columns:[],notes:[]});
  if(body.action==='projects')return ok({projects:[]});
  if(body.action==='analysis_list')return ok({analyses:[]});
  if(body.action==='decision_list')return ok({decisions:[]});
  if(body.action==='search')return ok({results:[]});
  if(['exercise_list','glucose_manual_list','checkin_list','steps_list','ringconn_night_list','outcome_list'].includes(body.action))return ok({entries:[],latest:null,counts:{wins:0,losses:0,unscored:0,total:0}});
  throw Error('Unexpected synthetic account data action '+String(body.action));
};

// Real generated browser tracks, synthetic recorder bytes; no device permission.
const mediaDevices = navigator.mediaDevices;
Object.defineProperty(navigator, 'mediaDevices', { value: mediaDevices });
Object.defineProperty(mediaDevices, 'getUserMedia', {
  value: async (constraints: MediaStreamConstraints) => {
    const { observeSyntheticMedia } = window as unknown as {
      observeSyntheticMedia?: (value: MediaStreamConstraints) => void;
    };
    observeSyntheticMedia?.(constraints);
    const { syntheticCameraStream } = window as unknown as {syntheticCameraStream?: () => MediaStream};
    if (constraints.video && syntheticCameraStream) return syntheticCameraStream();
    fixture.micRequests++;
    const audio = new AudioContext();
    const source = audio.createOscillator();
    const out = audio.createMediaStreamDestination();
    source.connect(out);
    source.start();
    for (const track of out.stream.getTracks()) {
      const stop = track.stop.bind(track);
      track.stop = () => {
        fixture.tracksStopped++;
        stop();
        void audio.close();
      };
    }
    return out.stream;
  },
});
class SyntheticRecorder {
  static isTypeSupported(){return true;}
  state='inactive';ondataavailable:((event:{data:Blob})=>void)|null=null;onstop:(()=>void)|null=null;onerror:(()=>void)|null=null;timer:ReturnType<typeof setInterval>|undefined;
  start(){this.state='recording';this.timer=setInterval(()=>this.ondataavailable?.({data:new Blob(['synthetic audio'])}),30);}
  stop(){if(this.state==='inactive')return;this.state='inactive';fixture.recorderStops++;clearInterval(this.timer);setTimeout(()=>this.onstop?.(),20);}
}
Object.defineProperty(window,'MediaRecorder',{value:SyntheticRecorder});
createRoot(document.getElementById('root')!).render(new URLSearchParams(location.search).has('strict')?<StrictMode><App/></StrictMode>:<App/>);
