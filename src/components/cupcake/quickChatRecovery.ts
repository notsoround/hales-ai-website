import { aiSharing } from './accountMode';
import { personalNamespace, personalStorage } from './personalStorage';
export type ChatReply = {ok:true;reply:string;model:string;sources?:{title?:string;url?:string}[];libraryUnavailable?:boolean;recordsUnavailable?:boolean;unavailableSources?:string[]};
/** Plain-words notice naming what the answer could not read, or null when nothing was missing. */
export function unavailableNotice(r:Pick<ChatReply,'libraryUnavailable'|'recordsUnavailable'|'unavailableSources'>):string|null{
  const named=Array.isArray(r.unavailableSources)?r.unavailableSources.filter(s=>typeof s==='string'&&s.trim()).slice(0,6):[];
  if(named.length)return `Couldn't read ${named.length===1?named[0]:named.slice(0,-1).join(', ')+' and '+named[named.length-1]} for this answer, so it doesn't include that data.`;
  if(r.libraryUnavailable||r.recordsUnavailable)return "Some of your records couldn't be read for this answer, so it may be missing details.";
  return null;
}
export type ReceivedAnswer = {threadId:string;turnId:string;attemptId:string;response:ChatReply};
export type PendingBegin = {threadId:string;turnId:string;text:string;parentTurnId:string|null;requestId?:string};
const answerPrefix = 'cupcake-quick-chat-answer:';
const beginPrefix = 'cupcake-quick-chat-begin:';
const answers = new Map<string,ReceivedAnswer>();
const begins = new Map<string,PendingBegin>();
let memoryScope = '';
function scopeMemory() { const scope = personalNamespace(); if (scope !== memoryScope) { answers.clear(); begins.clear(); memoryScope = scope; } }
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('cupcake-account-session-change',()=>{answers.clear();begins.clear();memoryScope='';});
export const callReviewDraftKey = 'cupcake-call-review-context';
export const recoveryEvent = 'cupcake-quick-chat-recovery-changed';
export const readChatStorage = (key:string) => {try{return personalStorage('sessionStorage').getItem(key)}catch{return null}};
export const writeChatStorage = (key:string,value:string|null) => {try{if(value===null)personalStorage('sessionStorage').removeItem(key);else personalStorage('sessionStorage').setItem(key,value);return true}catch{return false}};
const answerId = (answer:ReceivedAnswer) => answerPrefix+answer.threadId+':'+answer.turnId+':'+answer.attemptId;
function isAnswer(value:unknown):value is ReceivedAnswer {
  if(!value||typeof value!=='object')return false;
  const p=value as ReceivedAnswer;
  return typeof p.threadId==='string'&&typeof p.turnId==='string'&&typeof p.attemptId==='string'&&p.response?.ok===true&&typeof p.response.reply==='string'&&typeof p.response.model==='string';
}
export function receivedAnswers():ReceivedAnswer[] {
  scopeMemory();
  // Read the former single-answer slot once, retaining it until successful save.
  const legacy=readChatStorage('cupcake-quick-chat-unsaved-answer');
  try{const p=JSON.parse(legacy||'null');if(isAnswer(p))answers.set(answerId(p),p)}catch{/* A malformed draft cannot hide other received answers. */}
  try {
    for(let i=0;i<personalStorage('sessionStorage').length;i++) {
      const key=personalStorage('sessionStorage').key(i);
      if(key?.startsWith(answerPrefix)) {
        try {const p=JSON.parse(personalStorage('sessionStorage').getItem(key)||'null');if(isAnswer(p))answers.set(answerId(p),p)}
        catch {/* Keep other answers available. */}
      }
    }
  } catch {/* In-memory recovery still works when browser storage is unavailable. */}
  return [...answers.values()];
}
export function rememberAnswer(answer:ReceivedAnswer) {
  scopeMemory();
  answers.set(answerId(answer),answer);
  const persisted=writeChatStorage(answerId(answer),JSON.stringify(answer));
  window.dispatchEvent(new Event(recoveryEvent));
  return persisted;
}
export function forgetAnswer(answer:ReceivedAnswer) {
  scopeMemory();
  answers.delete(answerId(answer));
  writeChatStorage(answerId(answer),null);
  try{const old=JSON.parse(readChatStorage('cupcake-quick-chat-unsaved-answer')||'null');if(isAnswer(old)&&answerId(old)===answerId(answer))writeChatStorage('cupcake-quick-chat-unsaved-answer',null)}catch{/* Ignore malformed legacy data. */}
  window.dispatchEvent(new Event(recoveryEvent));
}
export function rememberBegin(begin:PendingBegin) {
  scopeMemory();
  begins.set(begin.threadId,begin);
  writeChatStorage(beginPrefix+begin.threadId,JSON.stringify(begin));
}
export function pendingBegin(threadId:string):PendingBegin|null {
  scopeMemory();
  if(begins.has(threadId))return begins.get(threadId)||null;
  try{const p=JSON.parse(readChatStorage(beginPrefix+threadId)||'null');if(p&&p.threadId===threadId&&typeof p.turnId==='string'&&typeof p.text==='string')return p}catch{/* The server remains the source of saved turn identities. */}
  return null;
}
export function forgetBegin(threadId:string) {
  scopeMemory();
  begins.delete(threadId);writeChatStorage(beginPrefix+threadId,null);
}

export function speechPieces(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.split(/(?<=[.!?])\s+/);
  const out: string[] = [];
  let buffer = '';
  for (const part of parts) {
    const next = buffer ? `${buffer} ${part}` : part;
    if (next.length > 240 && buffer) {
      out.push(buffer);
      buffer = part;
    } else buffer = next;
  }
  if (buffer) out.push(buffer);
  return out;
}

export function speakText(text: string, onDone?: () => void, voice?: SpeechSynthesisVoice, onError?: () => void): boolean {
  const synth = typeof window === 'undefined' ? undefined : window.speechSynthesis;
  if (!synth) return false;
  if (aiSharing && !voice?.localService) {
    voice = synth.getVoices?.().find(v=>v.localService && /^en(?:-|$)/i.test(v.lang));
    if (!voice) return false;
  }
  const chunks = speechPieces(text);
  if (!chunks.length) return true;
  synth.cancel();
  try { synth.resume(); } catch { /* Some browsers reject resume until speech starts. */ }
  chunks.forEach((chunk, index) => {
    const utterance = new SpeechSynthesisUtterance(chunk);
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || 'en-US';
    utterance.rate = 1;
    if (index === chunks.length - 1) utterance.onend = () => onDone?.();
    utterance.onerror = event => {
      if (event.error === 'canceled' || event.error === 'interrupted') { onDone?.(); return; }
      (onError ?? onDone)?.();
    };
    synth.speak(utterance);
  });
  return true;
}
