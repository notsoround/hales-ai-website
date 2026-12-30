import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Clock3, Utensils } from 'lucide-react';
import { accountData, invalidateAccountReads, sessionSnapshot, subscribeSession } from '../accountSession';
import { notifyDataChanged, notifyMealLogged, useDataChanged } from '../dataChanges';
import './talk-meal-check.css';

type Meal = {
  id: string; dueAt: string; description: string; state: 'scheduled' | 'due' | 'review';
  calories: number | null; proteinG: number | null;
};
type Answer = 'confirm' | 'skip' | 'snooze';
type Receipt = { state: 'logged' | 'skipped' | 'review' | 'scheduled'; mealId?: string; dueAt?: string };
const instant = (value: unknown): value is string => typeof value === 'string' &&
  /(Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
const quantity = (n: unknown) => n === null || (typeof n === 'number' && Number.isFinite(n) && n >= 0);
function valid(meals: Meal[]) {
  return Array.isArray(meals) && meals.every(m => m && typeof m.id === 'string' && m.id.trim() &&
    typeof m.description === 'string' && m.description.trim() && instant(m.dueAt) &&
    ['scheduled', 'due', 'review'].includes(m.state) && quantity(m.calories) && quantity(m.proteinG)) &&
    new Set(meals.map(m => m.id)).size === meals.length;
}

function localTime(iso: string) {
  const at = new Date(iso);
  const today = at.toDateString() === new Date().toDateString();
  return at.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit',
    ...(today ? {} : { month: 'short', day: 'numeric' }) });
}

type Props = { onFood: () => void; onVisible: (visible: boolean) => void };
export function TalkMealCheck(props: Props) {
  const { generation, identity } = useSyncExternalStore(subscribeSession, sessionSnapshot);
  return identity ? <MealList key={generation} generation={generation} {...props}/> : null;
}

// Keep a pending answer across tab changes. A remount must not send the same tap again.
const sending = new Set<number>();
const listAction = 'talk_meal_list';
function MealList({ generation, onFood, onVisible }: Props & { generation: number }) {
  const [meals, setMeals] = useState<Meal[]>([]);
  const [busy, setBusy] = useState<string>();
  const [receipt, setReceipt] = useState<'logged' | 'skipped'>();
  const [problem, setProblem] = useState('');
  const [readFailed, setReadFailed] = useState(false);
  const serverOffset = useRef(0);
  const reading = useRef<AbortController>();
  const mounted = useRef(false);
  const refresh = useCallback(() => {
    if (!mounted.current || sessionSnapshot().generation !== generation || document.hidden || sending.has(generation)) return;
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    accountData<{ meals: Meal[]; checkedAt?: string }>({ action: listAction }, controller.signal).then(reply => {
      if (controller.signal.aborted) return;
      if (!valid(reply.meals)) throw Error();
      if (instant(reply.checkedAt)) serverOffset.current = Date.parse(reply.checkedAt) - Date.now();
      setReadFailed(false);
      setMeals(reply.meals);
    }).catch(() => {
      if (!controller.signal.aborted) setReadFailed(true);
    });
  }, [generation]);

  // AccountLiveVoice emits call-review when either immediate or delayed evidence is ready.
  useDataChanged(['call-review', 'food'], refresh);
  useEffect(() => {
    mounted.current = true;
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      mounted.current = false;
      reading.current?.abort();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refresh]);
  useEffect(() => {
    // Only the server can mark a reminder due. A local timer can ask, never save.
    const next = Math.min(...meals.filter(m => m.state === 'scheduled').map(m => Date.parse(m.dueAt)));
    if (!Number.isFinite(next) || busy || readFailed) return;
    const wait = next - Date.now() - serverOffset.current;
    const timeout = window.setTimeout(refresh, wait > 0 ? Math.min(wait + 100, 2147483647) : 30000);
    return () => window.clearTimeout(timeout);
  }, [meals, refresh, busy, readFailed]);

  async function answer(meal: Meal, choice: Answer) {
    if (sending.has(generation) || generation !== sessionSnapshot().generation ||
        (meal.state !== 'due' && choice !== 'skip')) return;
    sending.add(generation);
    reading.current?.abort();
    setBusy(meal.id);
    setProblem('');
    setReceipt(undefined);
    let logged = '';
    try {
      const result = await accountData<Receipt>({ action: 'talk_meal_answer', id: meal.id, dueAt: meal.dueAt, answer: choice });
      if (choice === 'confirm' && result.state === 'logged' && typeof result.mealId === 'string' && result.mealId.trim()) {
        logged = result.mealId;
        setReceipt('logged');
      } else if (choice === 'skip' && result.state === 'skipped') {
        setReceipt('skipped');
      } else if (result.state === 'review') {
        setMeals(rows => rows.map(m => m.id === meal.id ? { ...m, state: 'review' } : m));
        return;
      } else if (choice === 'snooze' && result.state === 'scheduled' && instant(result.dueAt) &&
          Date.parse(result.dueAt) > Date.parse(meal.dueAt)) {
        const dueAt = result.dueAt;
        setMeals(rows => rows.map(m => m.id === meal.id ? { ...m, state: 'scheduled', dueAt } : m));
        return;
      } else throw Error();
      setMeals(rows => rows.filter(m => m.id !== meal.id));
    } catch {
      setProblem('Couldn’t confirm that change. Check Food before trying again.');
    } finally {
      sending.delete(generation);
      setBusy(undefined);
      if (generation === sessionSnapshot().generation) {
        invalidateAccountReads([listAction]);
        if (logged) notifyMealLogged(logged);
        else if (mounted.current) refresh();
        else notifyDataChanged('call-review');
      }
    }
  }
  const visible = !!(meals.length || problem || receipt);
  useEffect(() => { onVisible(visible); }, [onVisible, visible]);
  if (!visible) return null;
  return <section aria-label="Meals from Talk" className="nx-talk-meals">
    {receipt && <div className="nx-talk-receipt"><strong role="status">{receipt === 'logged' ? 'Saved to Food' : 'Reminder dismissed'}</strong>
      {receipt === 'logged' && <button type="button" onClick={onFood}>Open Food</button>}
      <button type="button" onClick={() => setReceipt(undefined)}>Done</button></div>}
    {(problem || readFailed) && <div className="nx-talk-receipt">
      <span role="status">{problem || 'Couldn’t refresh meal reminders.'}</span>
      <button type="button" onClick={onFood}>Open Food</button>
      <button type="button" disabled={!!busy} onClick={() => { setProblem(''); refresh(); }}>Check again</button>
    </div>}
    {meals.map(meal => {
      const review = meal.state === 'review', scheduled = meal.state === 'scheduled';
      const Icon = scheduled ? Clock3 : Utensils;
      const estimate = [meal.calories !== null && meal.calories + ' kcal', meal.proteinG !== null && meal.proteinG + ' g protein'].filter(Boolean);
      return <article key={meal.id} aria-busy={busy === meal.id} className={scheduled ? 'nx-talk-planned' : undefined}>
        <div className="nx-talk-when"><Icon size={15} aria-hidden/>From Talk · {scheduled ? 'Check in at ' : ''}
          <time dateTime={meal.dueAt}>{localTime(meal.dueAt)}</time></div>
        <strong>{meal.description}</strong>
        {!!estimate.length && <p>Estimated {estimate.join(' · ')}</p>}
        <p>{scheduled ? 'Waiting for your confirmation.' : review ? 'Possible match in Food. Check it before adding anything.' : 'Did you have this?'}</p>
        <div className="nx-talk-choices">
          {review ? <button type="button" onClick={onFood}>Open Food</button> : !scheduled && <>
            <button type="button" className="nx-talk-confirm" disabled={!!busy || readFailed}
              onClick={() => void answer(meal, 'confirm')}>I had it · Log now</button>
            <button type="button" disabled={!!busy || readFailed}
              onClick={() => void answer(meal, 'snooze')}>Not yet · 30 min</button>
          </>}
          <button type="button" disabled={!!busy || readFailed}
            onClick={() => void answer(meal, 'skip')}>{review ? 'Dismiss' : 'Skip'}</button>
        </div>
        {busy === meal.id && <p role="status">Checking…</p>}
      </article>;
    })}
  </section>;
}
