import type { VoiceSession, InterviewTurn as Caption } from '../accountVoice';
import type { Intake } from '../useAccountIntake';
import { answerInterview, interviewControlWord, interviewFields, interviewQuestionFromText, startInterview, type InterviewField, type InterviewState } from './interview.ts';
import { guides, type Answers } from './model.ts';

export function fieldKey(key?: string): key is InterviewField {
  return interviewFields.some(f=>f===key);
}

// Only the step and two bitsets go into the existing, owner-scoped draft.
// Never store raw captions, answers, consent or a call key in browser storage.
function mask(fields: InterviewField[]) {
  return interviewFields.reduce((n,f,i)=>fields.includes(f) ? n | (1<<i) : n,0).toString(36);
}
function decode(value:string) {
  const n=parseInt(value,36);
  return interviewFields.filter((_,i)=>n & (1<<i));
}
export function initialInterview(profile:Intake) {
  const answers=profile.answers;
  const match=profile.status==='draft' && /^iv-([a-z]+)-([a-z0-9]{1,3})-([a-z0-9]{1,3})$/.exec(answers.guided?.step || '');
  if(match && (fieldKey(match[1])||match[1]==='review')){
    const state=startInterview(answers,match[1],decode(match[2]));
    state.skipped=decode(match[3]).filter(f=>state.completed.includes(f));
    return state;
  }
  return startInterview(answers);
}
export function interviewPayload(state:InterviewState,draft:boolean):Answers {
  const a=state.answers;
  const guided={...a.guided};
  delete guided.step;
  if(draft)guided.step=['iv',state.field,mask(state.completed),mask(state.skipped)].join('-');
  // This path cannot grant personal conversation modes or select pronouns.
  delete guided.pronouns;delete guided.engagement;delete guided.engagementFor;
  const style=a.coachingStyle || 'direct';
  if(!guides.some(([id,,,tone])=>id===guided.avatar && style===tone))
    guided.avatar=style==='gentle'?'jade':style==='practical'?'sunny':'roxy';
  return {...a,coachingStyle:style,guided};
}

export type Dialogue = {
  sessionId:string; state:InterviewState; ready:boolean; received:Set<string>; missed:number;
};
export function beginDialogue(state:InterviewState,sessionId:string):Dialogue {
  return {state:{...state,paused:false},sessionId,ready:false,received:new Set(),missed:0};
}
// Exactly one answer window per recognized question. Never shift an answer
// into the adjacent field on silence, duplicate delivery or an off-script turn.
export function hear(d:Dialogue,turn:Caption):Dialogue {
  if(!turn.id || turn.sessionId!==d.sessionId || d.state.field==='review' || d.state.paused) return d;
  const key=turn.role+':'+turn.id;
  if(d.received.has(key) || d.received.size>=512)return d;
  const received=new Set(d.received).add(key);
  const field=d.state.field;
  if(turn.role==='assistant'){
    const asked=interviewQuestionFromText(turn.text);
    if(!asked)return {...d,received,ready:turn.text.includes('?')?false:d.ready};
    return {...d,received,ready:asked===field};
  }
  const stop=interviewControlWord(turn.text);
  if(!d.ready && !stop)return {...d,received,missed:d.missed+1};
  const state=answerInterview(d.state,{sessionId:d.sessionId,turnId:turn.id,field,text:turn.text,final:true});
  return {...d,received,state,ready:false};
}

// Discard the speculative view. Re-run the same reducer only over the server's
// authenticated provider read. No live caption ever becomes a save payload.
export function verifiedDialogue(base:InterviewState,session:VoiceSession,short=false) {
  const result=session.result;
  if(session.state!=='ended'||session.purpose!=='intake'||!result||
    result.source!=='vapi_authenticated_call_read'||!fieldKey(session.intakeStep)||
    session.intakeStep!==base.field||!result.messages.some(m=>m.role==='user'&&m.message.trim()))return;
  let d=beginDialogue(base,session.sessionId);
  result.messages.forEach((m,i)=>{
    if(short&&d.state.field==='style')return;
    const id=m.providerMessageId || 'turn-'+(m.providerMessageOrdinal??i);
    d=hear(d,{id,role:m.role==='user'?'user':'assistant',text:m.message,sessionId:session.sessionId});
  });
  return d;
}
