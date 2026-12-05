import { useEffect, useRef, useState } from 'react';
import { Headphones, PencilLine } from 'lucide-react';
import { accountData, AccountRequestError } from './accountSession';
import { MealDialog } from './MealDialog';
import { personalStorage } from './personalStorage';
import type { VoiceSession } from './accountVoice';
import './account-intake.css';

export type CoachingStyle = 'gentle' | 'direct' | 'practical';
type Answers = {
  goal: string | null;
  dietaryPreferences: string[];
  foodsToAvoid: string[];
  coachingStyle: CoachingStyle | null;
};
type Intake = {
  schemaVersion: 1;
  revision: number;
  status: 'not_started' | 'draft' | 'complete';
  answers: Answers;
};
type IntakeResponse = { intake: Intake };
const laterKey = 'intake-v1-remind-later';
function dismissed() {
  try { return personalStorage('localStorage').getItem(laterKey) === '1'; } catch { return false; }
}

export function useAccountIntake(enabled: boolean) {
  const [profile, setProfile] = useState<Intake | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setLoadError(false);
    accountData<IntakeResponse>({ action: 'intake_get' }, controller.signal)
      .then(result => {
        if (!controller.signal.aborted && result.intake?.schemaVersion === 1) setProfile(result.intake);
      })
      .catch(error => {
        if (!controller.signal.aborted && (!(error instanceof AccountRequestError) || error.code !== 'intake_not_ready')) setLoadError(true);
      });
    return () => controller.abort();
  }, [enabled, retry]);
  return { profile, setProfile, loadError, reload: () => setRetry(value => value + 1) };
}

export function IntakeInvitation({ profile, onOpen }: { profile: Intake; onOpen: () => void }) {
  const [later, setLater] = useState(dismissed);
  if (later || profile.status === 'complete') return null;
  function remindLater() {
    setLater(true);
    try { personalStorage('localStorage').setItem(laterKey, '1'); } catch { /* Still dismissed for this visit. */ }
  }
  return <aside className="cc-intake-invite" aria-label="Personal setup">
    <div><strong>{profile.status === 'draft' ? 'Pick up your setup' : 'What would you like help with?'}</strong>
      <p>Choose how Cupcake supports you.</p></div>
    <button className="cc-secondary" onClick={onOpen}>{profile.status === 'draft' ? 'Continue setup' : 'Personalize Cupcake'}</button>
    <button className="cc-text-button" onClick={remindLater}>Later</button>
  </aside>;
}

function list(text: string) { return text.split(/[,\n]/).map(item => item.trim()).filter(Boolean); }

export function AccountIntake({ profile, interview, busy, onInterview, onSaved, onClose }: {
  profile: Intake; interview?: VoiceSession; busy: boolean;
  onInterview: () => void; onSaved: (profile: Intake) => void; onClose: () => void;
}) {
  const [base, setBase] = useState(profile);
  const [editing, setEditing] = useState(!!interview || profile.status !== 'not_started');
  const [goal, setGoal] = useState(profile.answers.goal || '');
  const [diet, setDiet] = useState(profile.answers.dietaryPreferences.join(', '));
  const [avoid, setAvoid] = useState(profile.answers.foodsToAvoid.join(', '));
  const [style, setStyle] = useState<CoachingStyle | ''>(profile.answers.coachingStyle || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const request = useRef<{ payload: string; id: string } | null>(null);
  const lock = useRef(false);
  const turns = interview?.result?.messages.filter(line => line.role === 'user');
  async function reload() {
    try {
      const { intake } = await accountData<IntakeResponse>({ action: 'intake_get' });
      setBase(intake); setGoal(intake.answers.goal || ''); setStyle(intake.answers.coachingStyle || '');
      setDiet(intake.answers.dietaryPreferences.join(', ')); setAvoid(intake.answers.foodsToAvoid.join(', '));
      request.current = null; setConflict(false); setError('');
    } catch { setError('Couldn’t load your saved answers. Try again.'); }
  }
  async function save(status: 'draft' | 'complete') {
    if (lock.current || conflict) return;
    const dietaryPreferences = list(diet), foodsToAvoid = list(avoid);
    if ([dietaryPreferences, foodsToAvoid].some(values => values.length > 12 || values.some(value => value.length > 80))) {
      setError('Use up to 12 entries per list, with 80 characters or fewer per entry.'); return;
    }
    if (status === 'complete' && !goal.trim()) { setError('Add a goal, or save a draft to come back later.'); return; }
    const body = { action: 'intake_save', expectedRevision: base.revision, schemaVersion: 1, confirmed: true, status,
      answers: { goal: goal.trim() || null, coachingStyle: style || null, dietaryPreferences, foodsToAvoid },
      ...(interview ? { voiceSessionId: interview.sessionId } : {}) };
    const payload = JSON.stringify(body);
    if (request.current?.payload !== payload) request.current = { payload, id: crypto.randomUUID() };
    lock.current = true; setSaving(true); setError('');
    try {
      const { intake } = await accountData<IntakeResponse>({ ...body, requestId: request.current.id });
      if (intake?.schemaVersion !== 1 || intake.status !== status) throw Error();
      onSaved(intake);
    } catch (cause) {
      if (cause instanceof AccountRequestError && cause.code === 'intake_changed') {
        setConflict(true); setError('Your setup changed on another device. Load the saved answers to continue editing.');
      } else { setError('Save could not be confirmed. Your answers are still here. Try again.'); }
    } finally { lock.current = false; setSaving(false); }
  }
  return <MealDialog open heading={interview ? 'Review your interview' : 'Personal setup'} closeLabel="Close personal setup" onClose={() => { if (!saving) onClose(); }}>
    <div className="cc-intake">
      {!editing ? <><h3>How would you like to start?</h3>
        <button className="cc-primary" disabled={busy} onClick={onInterview}><Headphones size={18}/> Talk it through</button>
        <p className="cc-muted">A short voice interview in the app. You review your answers before they become preferences.</p>
        <button className="cc-secondary" onClick={() => setEditing(true)}><PencilLine size={18}/> Enter my answers</button></> :
        <><h3>What would help right now?</h3>
          {interview && <details open><summary>Your interview answers</summary>
            {turns?.map((line, index) => <div key={index} className="cc-intake-answer">
              <p>{line.message}</p>
              {line.message.trim().length <= 300 && <button type="button" className="cc-text-button" disabled={saving || conflict} onClick={() => setGoal(line.message.trim())}>Use as my goal</button>}
            </div>)}
            {!turns?.length && <p>You can enter your answers below.</p>}
          </details>}
          <form onSubmit={event => { event.preventDefault(); void save('complete'); }}>
            <fieldset disabled={saving || conflict}>
              <label>Your goal<textarea value={goal} maxLength={300} rows={2} onChange={e => setGoal(e.target.value)} placeholder="What would you like Cupcake to help you do?"/></label>
              <label>Coaching style<select value={style} onChange={e => setStyle(e.target.value as CoachingStyle | '')}>
                <option value="">No preference</option><option value="gentle">Gentle</option><option value="direct">Direct</option><option value="practical">Practical</option>
              </select></label>
              <label>Food preferences <small>Optional · separate with commas</small><input value={diet} onChange={e => setDiet(e.target.value)}/></label>
              <label>Foods to avoid <small>Optional · separate with commas</small><input value={avoid} onChange={e => setAvoid(e.target.value)}/></label>
              <div className="cc-action-row"><button className="cc-primary" type="submit">{saving ? 'Saving…' : 'Save my preferences'}</button>
                {base.status !== 'complete' && <button className="cc-secondary" type="button" onClick={() => void save('draft')}>Save draft</button>}</div>
            </fieldset>
          </form>
          {!interview && <button className="cc-text-button" disabled={busy || saving} onClick={onInterview}>Start a voice interview</button>}
        </>}
      {error && <p role="alert">{error}</p>}
      {conflict && <button className="cc-secondary" onClick={() => void reload()}>Replace draft with saved answers</button>}
    </div>
  </MealDialog>;
}
