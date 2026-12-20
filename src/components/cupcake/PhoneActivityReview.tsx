import { useEffect, useState } from 'react';
import { type Conversation, libraryRequest } from './library';
import { type ActivityReview } from './accountVoicePostCall';
import { type ExerciseEntry, exerciseReceiptId } from './exerciseApi';
import { mentionsUnresolvedWorkout, phoneActivityDrafts, savedPhoneSets, validPhoneActivity, PHONE_SETTLE_MS } from './phoneActivityDrafts';
import { phoneTranscriptForCards } from './assistantActionsModel';
import { assertGeneration, sessionSnapshot } from './accountSession';
import ActivityReviewCard from './ActivityReviewCard';
import VoiceSaveCards from './VoiceSaveCards';

type Result = { call: Conversation; drafts: ActivityReview[]; savedSets: string[] };
const label = (n: number, name: string) => n.toLocaleString('en-US') + ' ' +
  (n === 1 ? name.replace(/s$/, '') : name).replace(/^(push|pull|sit)up/, '$1-up');

async function current(call: Conversation, generation: number) {
  assertGeneration(generation);
  const {document} = await libraryRequest<{document: Conversation}>({action:'fetch', id:call.id});
  assertGeneration(generation);
  if (document.id !== call.id || !document.phoneActivity || document.phoneActivity.version !== 1 ||
      (document.phoneActivity.status === 'checking' && document.journalCard === undefined) || document.isCurrentSourceVersion !== true ||
      document.sourceVersion !== call.sourceVersion || document.provenance?.sourceObjectId !== call.provenance?.sourceObjectId)
    throw Error('Reopen this call');
  return document;
}

async function preview(call: Conversation, generation: number): Promise<Result> {
  const drafts = await phoneActivityDrafts(call);
  const savedSets: string[] = [];
  if (drafts.some(d => d.exercise)) {
    const end = Date.parse(call.provenance!.occurredAt!);
    assertGeneration(generation);
    const {entries} = await libraryRequest<{entries: ExerciseEntry[]}>({
      action:'exercise_list', start:new Date(end-1000).toISOString(), end:new Date(end+1000).toISOString(), limit:100,
    });
    assertGeneration(generation);
    if (!Array.isArray(entries) || entries.length === 100) throw Error('Could not check saved sets');
    for (const draft of drafts) {
      if (!draft.exercise) continue;
      const id = await exerciseReceiptId(draft.exercise.requestId);
      const existing = entries.find(e => e.id === id);
      if (!existing) continue;
      const item = existing.items?.[0];
      if (item?.activity !== draft.exercise.activity || !Number.isSafeInteger(item.reps) || !item.reps || item.reps < 1 || item.reps > 1000)
        throw Error('Workout changed');
      savedSets.push(label(item.reps, item.activity));
      delete draft.exercise;
    }
  }
  return {call, savedSets, drafts:drafts.filter(d => d.steps || d.exercise)};
}

export default function PhoneActivityReview({ call, onJournal }: { call: Conversation; onJournal:(document:Conversation)=>void }) {
  const [generation] = useState(() => sessionSnapshot().generation);
  const [heard, setHeard] = useState<string[]>([]);
  const [result, setResult] = useState<Result>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let mounted = true;
    const delay = Date.parse(call.provenance?.occurredAt || '') + PHONE_SETTLE_MS - Date.now();
    if (!Number.isFinite(delay) || delay > PHONE_SETTLE_MS) { setFailed(true); return; }
    // Give immediate feedback while the automatic writer can still finish.
    // No controls or AI request until a fresh read confirms the final status.
    if (delay > 0 && call.phoneActivity?.status !== 'checking') {
      void phoneActivityDrafts(call).then(items => {
        if (mounted) setHeard(items.flatMap(({steps,exercise}) => [
          steps?.count === null ? 'Check step count' : steps ? label(steps.count,'steps') : '', exercise ? label(exercise.reps, exercise.activity) : '',
        ]).filter(Boolean));
      }).catch(() => {});
    }
    const check = async () => {
      try {
        const latest = delay > 0 || retry || call.phoneActivity?.status === 'checking' ? await current(call, generation) : call;
        if (latest.journalCard !== undefined) {
          if (mounted) onJournal(latest);
          return;
        }
        const next = await preview(latest, generation);
        if (mounted) setResult(next);
      } catch { if (mounted) setFailed(true); }
    };
    const timer = window.setTimeout(check, Math.max(delay, 0));
    return () => { mounted = false; clearTimeout(timer); };
  }, [call, generation, retry, onJournal]);
  const record = result?.call ?? call;
  const status = record.phoneActivity;
  if (status?.version !== 1 || record.isCurrentSourceVersion !== true ||
      record.provenance?.attribution?.participantIdentity !== 'owner' ||
      (status.status !== 'checking' && !validPhoneActivity(record, status))) return null;
  const {stepsAdded, exercises} = status;
  const saved = status.status === 'saved' ? [
    ...(stepsAdded ? ['+' + label(stepsAdded, 'steps')] : []),
    ...savedPhoneSets(status).map(item => label(item.reps, item.activity)),
  ] : [];
  saved.push(...(result?.savedSets || []));
  const drafts = result?.drafts ?? [];
  const transcript = result && phoneTranscriptForCards(record.text || record.transcript || '');
  const beforeSave = async (requestId: string) => {
    const latest = await current(record, generation);
    if (latest.journalCard !== undefined) {
      onJournal(latest);
      throw Error('Use the updated call review');
    }
    const next = await phoneActivityDrafts(latest);
    if (!next.some(d => d.steps?.requestId === requestId || d.exercise?.requestId === requestId))
      throw Error('This call has changed');
  };
  const sessionId = 'phone-' + call.id;
  return <section className="cc-phone-activity" aria-label="From this call">
    {saved.length > 0 && <p role="status"><strong>Saved in Fitness</strong><br/>{saved.join(' · ')}</p>}
    {status.exerciseDeleted && <p className="cc-small">A removed workout stays removed.</p>}
    {failed ? <p role="alert">Couldn’t verify the activity for this call. <button type="button" className="cc-text-button"
      onClick={() => { setFailed(false); setRetry(n => n+1); }}>Check again</button></p>
    : !result ? <div role="status">
        {!!heard.length && <p><strong>Heard on this call</strong><br/>{heard.join(' · ')}</p>}
        {!exercises && <p className="cc-muted cc-small">Checking what reached Fitness. This can take a few minutes.</p>}
      </div>
    : drafts.length ? <ActivityReviewCard review={drafts[0]} additional={drafts.slice(1)} beforeSave={beforeSave}/>
    : !saved.length && <p className="cc-muted cc-small">{mentionsUnresolvedWorkout(record)
      ? 'Workout counts are unverified. Open the full transcript to check what you reported before logging it.'
      : 'No new activity verified for this call. Check Fitness before adding anything.'}</p>}
    {transcript && <VoiceSaveCards key={sessionId} sessionId={sessionId} transcriptText={transcript}
      recordedAt={record.provenance?.occurredAt}
      suppressMeals={!!record.phoneMealCorrection}
      suppressSteps={!!status.handledSteps || drafts.some(d => !!d.steps)}
      suppressExercise={!!status.handledExercise || drafts.some(d => !!d.exercise) || !!result?.savedSets.length} />}
  </section>;
}
