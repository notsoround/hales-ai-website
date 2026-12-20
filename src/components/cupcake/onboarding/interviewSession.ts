import type { VoiceSession, InterviewTurn as Caption } from '../accountVoice';
import type { Intake } from '../useAccountIntake';
import { answerInterview, appendInterviewFood, interviewControlWord, interviewFields, interviewQuestionFromText,
  pendingWeightNumber, startInterview, type InterviewField, type InterviewState } from './interview.ts';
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
  // Only keep unfinished, adjacent list captions in this call's in-memory view.
  pendingFood?:string;
  addFood?:'diet'|'avoid';
  pendingWeight?:number;
  questionPart?:string;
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
    const sample=turn.text.trim();
    const joined=d.questionPart ? d.questionPart+' '+sample : sample;
    const asked=interviewQuestionFromText(sample) ?? interviewQuestionFromText(joined);
    const next={...d,received,pendingFood:undefined,addFood:undefined,pendingWeight:undefined,questionPart:undefined};
    // The answer may come as "165" followed by a short units question.
    // A different question or unrelated speech always clears the number.
    const unitsOnly=/^(?:(?:was that|is that|did you mean|do you mean) )?(?:in )?(?:pounds|kilos|kilograms)(?:,? or (?:pounds|kilos|kilograms))?[?.]?$/i.test(sample);
    if((field==='weight'||field==='target') && unitsOnly && (d.ready||d.pendingWeight!==undefined))
      return {...next,ready:true,pendingWeight:d.pendingWeight};
    if(!asked){
      const questionPart=!sample.includes('?') && joined.length<320 ? joined : undefined;
      return {...next,questionPart,ready:sample.includes('?')?false:d.ready};
    }
    // A skipped or unparseable reply cannot make the rest of a call disappear.
    // Only resync on a clearly recognized *next* prompt after a failed answer.
    // Preserve any existing value, flag it for review and never borrow speech
    // from that turn to fill another field.
    const bypassWeight=(field==='weight'||field==='direction')&&asked==='days';
    if(asked!==field && d.state.clarify && !d.state.returnTo &&
        (bypassWeight || interviewFields.indexOf(asked)===interviewFields.indexOf(field)+1) &&
        !d.state.completed.includes(asked) && asked!=='direction' && asked!=='target'){
      const needsReview=[...new Set([...(d.state.needsReview||[]),field])];
      return {...next,ready:true,missed:d.missed+1,state:{...d.state,field:asked,clarify:undefined,needsReview}};
    }
    // A separate “In pounds or kilos?” caption completes the same prompt.
    // Keep only the short lead-in, never a preceding answer or a stale prompt.
    const questionPart=asked===field && sample.length<250 && /\b(?:weight|height|tall)[.?!]?$/i.test(sample) ? sample : undefined;
    return {...next,ready:asked===field,questionPart,pendingWeight:asked===field?d.pendingWeight:undefined};
  }
  const stop=interviewControlWord(turn.text);
  const next={...d,received,pendingFood:undefined,addFood:undefined,pendingWeight:undefined,questionPart:undefined,ready:false};
  if(!d.ready && !stop && d.addFood){
    const state=appendInterviewFood(d.state,d.addFood,turn.text);
    if(state)return {...next,state,addFood:d.addFood};
  }
  const unit=d.pendingWeight!==undefined && /^(?:in )?(kgs?|kilos?|kilograms?|lbs?|pounds?)(?:,? please)?[.!]?$/i.exec(turn.text.trim());
  if(!d.ready && !stop && !unit)return {...next,missed:d.missed+1};
  const text=unit ? d.pendingWeight+' '+unit[1] :
    d.pendingFood && !stop && !/^(?:skip|pass|next|prefer not to|no\b|none\b)/i.test(turn.text.trim())
    ? d.pendingFood+' '+turn.text : turn.text;
  // Vapi sometimes sends one final caption before a list has ended.
  // A trailing conjunction, hesitation or comma can continue until Cupcake
  // speaks. Never accept an incomplete list as a confirmed empty exclusion.
  if(!stop && (field==='diet'||field==='avoid') && text.length<=1000 &&
      /(?:[,;&]|\b(?:and|um+|u+h+|erm+|let['’]s see)[.,]?)\s*$/i.test(text)){
    return {...next,ready:true,pendingFood:text,state:{...d.state,clarify:'Finish the list, or check it at review.'}};
  }
  const state=answerInterview(d.state,{sessionId:d.sessionId,turnId:turn.id,field,text,final:true});
  if((field==='weight'||field==='target') && state.field===field && state.clarify)
    return {...next,state,pendingWeight:pendingWeightNumber(text,field)};
  if((field==='avoid'||field==='diet') && state.last===field && state.field!==field &&
      !stop && !state.skipped.includes(field))return {...next,state,addFood:field};
  return {...next,state};
}

// Discard the speculative view. Re-run the same reducer only over the server's
// authenticated provider read. No live caption ever becomes a save payload.
export function verifiedDialogue(base:InterviewState,session:VoiceSession,short=false) {
  const result=session.result;
  if(session.state!=='ended'||session.purpose!=='intake'||!result||
    result.source!=='vapi_authenticated_call_read'||!fieldKey(session.intakeStep)||
    session.intakeStep!==base.field||!result.messages.some(m=>m.role==='user'&&m.message.trim()))return;
  let d=beginDialogue(base,session.sessionId);
  for(const [i,m] of result.messages.entries()){
    // Quick ends before the fourth prompt. Include adjacent fragments of the
    // final food answer already present in the authenticated call result.
    if(short&&d.state.field==='style'&&(!d.addFood||m.role!=='user'||interviewControlWord(m.message)))break;
    const id=m.providerMessageId || 'turn-'+(m.providerMessageOrdinal??i);
    d=hear(d,{id,role:m.role==='user'?'user':'assistant',text:m.message,sessionId:session.sessionId});
  }
  return d;
}
