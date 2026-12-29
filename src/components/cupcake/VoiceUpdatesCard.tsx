import { useState } from 'react';
import { Check, Loader2, Sparkles } from 'lucide-react';
import { ACCOUNT_SESSIONS, aiSharing } from './accountMode';
import { accountData, sessionSnapshot } from './accountSession';
import { notifyDataChanged, type DataArea } from './dataChanges';
import { burnedLabel, chicagoDate, formatExerciseItem } from './exerciseApi';
import { matchesSavedExercise, saveVoiceExercise, voiceExerciseDrafts, voiceUserSpeech, type VoiceExercise, type SavedExercise } from './voiceExercise';
import { readLab } from './labsFlags';
import { libraryRequest } from './library';
import './noir/noir-plan.css';

type NutrientKey = 'calories' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g' | 'sugar_g';
type MealTotal = Partial<Record<NutrientKey, number>>;

export type ExtractedUpdateItem =
  | { kind: 'meal'; edited?: boolean; receipt?: string; autoApplyEstimate?: boolean; generateIllustration?: boolean; id: string; requestId: string; checked: boolean; applied: boolean; error?: string; description: string; consumedAt: string; total: MealTotal }
  | { kind: 'weight'; id: string; requestId: string; checked: boolean; applied: boolean; error?: string; observedAt: string; weightLb: number }
  | (VoiceExercise & { kind: 'exercise'; id: string; checked: boolean; applied: boolean; error?: string })
  | { kind: 'outcome'; id: string; requestId: string; checked: boolean; applied: boolean; error?: string; title: string; outcome: 'win' | 'loss'; note: string; date: string };

type RawExtractResponse = {
  meals?: unknown[];
  weightLb?: unknown;
  exercises?: unknown[];
  outcomes?: unknown[];
};

const asRecord = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

const finiteIn = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined;

const validIso = (v: unknown): string | undefined =>
  typeof v === 'string' && /(Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v)) ? v : undefined;

function cleanClause(raw: string): string {
  return raw.replace(/^(?:you|assistant|cupcake|me|i)\s*:\s*/i, '').replace(/\s+/g, ' ').trim();
}

function parseNutrients(text: string): MealTotal {
  const total: MealTotal = {};
  const cal = /\b(\d{1,5})\s*(?:k?cal(?:ories)?)\b/i.exec(text);
  const pro = /\b(\d{1,4}(?:\.\d+)?)\s*g?\s*protein\b/i.exec(text);
  const carb = /\b(\d{1,4}(?:\.\d+)?)\s*g?\s*(?:total\s+)?carbs?\b/i.exec(text);
  const fat = /\b(\d{1,4}(?:\.\d+)?)\s*g?\s*fat\b/i.exec(text);
  const fiber = /\b(\d{1,4}(?:\.\d+)?)\s*g?\s*fiber\b/i.exec(text);
  const sugar = /\b(\d{1,4}(?:\.\d+)?)\s*g?\s*sugar\b/i.exec(text);
  if (cal) total.calories = Number(cal[1]);
  if (pro) total.protein_g = Number(pro[1]);
  if (carb) total.carbs_g = Number(carb[1]);
  if (fat) total.fat_g = Number(fat[1]);
  if (fiber) total.fiber_g = Number(fiber[1]);
  if (sugar) total.sugar_g = Number(sugar[1]);
  return total;
}

/** Client-side fallback extractor when the backend extractor is unavailable. */
function extractUpdatesLocally(transcriptText: string, now = Date.now()): ExtractedUpdateItem[] {
  const items: ExtractedUpdateItem[] = [];
  const nowIso = new Date(now).toISOString();
  const today = chicagoDate(now);
  const lines = transcriptText
    .split(/\n+|(?<=[.!?])\s+/)
    .map(cleanClause)
    .filter(line => line.length >= 4 && !/^(?:okay|ok|got it|sounds good|thanks|thank you|hi|hello|bye)\b/i.test(line));

  let weightFound: number | null = null;
  const seenMeals = new Set<string>();
  const seenOutcomes = new Set<string>();

  for (const line of lines) {
    // Weight (lb)
    if (weightFound === null) {
      const w = /\b(?:weigh(?:ed|t|ing)?(?:\s+(?:is|was|in\s+at|at))?|(?:down|up)\s+to|scale(?:\s+said)?)\s+(\d{2,3}(?:\.\d+)?)\s*(?:lbs?|pounds?)\b/i.exec(line)
        || /\b(\d{2,3}(?:\.\d+)?)\s*(?:lbs?|pounds?)\s+(?:this morning|today)\b/i.exec(line);
      if (w) {
        const val = Number(w[1]);
        if (Number.isFinite(val) && val >= 60 && val <= 700) {
          weightFound = Math.round(val * 10) / 10;
          items.push({ kind: 'weight', id: `w-${items.length}`, requestId: '', checked: true, applied: false, observedAt: nowIso, weightLb: weightFound });
          continue;
        }
      }
    }

    // Wins / Setbacks
    const winMatch = /\b(?:big\s+win|win|proud(?:\s+of|\s+that)?|milestone|stuck\s+to|hit\s+my\s+goal)\b[:\s-]*(.+)?/i.exec(line);
    const lossMatch = /\b(?:setback|binge[d]?|slipped|missed\s+my\s+goal|struggled\s+with|cheated\s+on)\b[:\s-]*(.+)?/i.exec(line);
    if (winMatch || lossMatch) {
      const outcome: 'win' | 'loss' = winMatch ? 'win' : 'loss';
      const title = line.slice(0, 100);
      const key = `${outcome}:${title.toLowerCase()}`;
      if (!seenOutcomes.has(key)) {
        seenOutcomes.add(key);
        items.push({ kind: 'outcome', id: `out-${items.length}`, requestId: '', checked: true, applied: false, title, outcome, note: line.slice(0, 400), date: today });
      }
      continue;
    }

    // Meals
    const mealMatch = /\b(?:had|ate|eating|for\s+(?:breakfast|lunch|dinner|snack)|breakfast\s+(?:was|is)|lunch\s+(?:was|is)|dinner\s+(?:was|is)|drank)\b\s+(.+)/i.exec(line);
    if (mealMatch) {
      const desc = mealMatch[1].replace(/,?\s*(?:about|around)?\s*\d+\s*(?:k?cal(?:ories)?|g\s*(?:protein|carbs?|fat|fiber|sugar)).*$/i, '').trim() || line;
      const cleanDesc = desc.slice(0, 200);
      const key = cleanDesc.toLowerCase();
      if (cleanDesc.length >= 2 && !seenMeals.has(key)) {
        seenMeals.add(key);
        items.push({ kind: 'meal', id: `meal-${items.length}`, requestId: '', checked: true, applied: false, description: cleanDesc, consumedAt: nowIso, total: parseNutrients(line) });
      }
    }
  }

  return items;
}

function normalizeServerExtract(raw: RawExtractResponse, now = Date.now()): ExtractedUpdateItem[] {
  const items: ExtractedUpdateItem[] = [];
  const nowIso = new Date(now).toISOString();
  const today = chicagoDate(now);

  if (Array.isArray(raw.meals)) {
    for (const entry of raw.meals) {
      const rec = asRecord(entry);
      const description = typeof entry === 'string' ? entry.trim()
        : rec && typeof rec.description === 'string' ? rec.description.trim()
        : rec && typeof rec.name === 'string' ? rec.name.trim()
        : rec && typeof rec.title === 'string' ? rec.title.trim() : '';
      if (!description) continue;
      const totalRec = rec ? asRecord(rec.total) : null;
      const total: MealTotal = {};
      const pick = (k: NutrientKey, max: number, ...aliases: string[]) => {
        const candidates = [totalRec?.[k], rec?.[k], ...aliases.map(a => rec?.[a])];
        for (const c of candidates) { const n = finiteIn(c, 0, max); if (n !== undefined) { total[k] = n; return; } }
      };
      pick('calories', 20000, 'kcal');
      pick('protein_g', 2000, 'protein');
      pick('carbs_g', 3000, 'carbs');
      pick('fat_g', 2000, 'fat');
      pick('fiber_g', 2000, 'fiber');
      pick('sugar_g', 2000, 'sugar');
      items.push({
        kind: 'meal', id: `meal-${items.length}`, requestId: '', checked: true, applied: false,
        description: description.slice(0, 300),
        consumedAt: validIso(rec?.consumedAt) || validIso(rec?.at) || nowIso,
        total,
      });
    }
  }

  const weight = finiteIn(raw.weightLb, 60, 700);
  if (weight !== undefined) {
    items.push({ kind: 'weight', id: `w-${items.length}`, requestId: '', checked: true, applied: false, observedAt: nowIso, weightLb: Math.round(weight * 10) / 10 });
  }

  if (Array.isArray(raw.outcomes)) {
    for (const entry of raw.outcomes) {
      const rec = asRecord(entry);
      if (!rec) continue;
      const title = (typeof rec.title === 'string' ? rec.title : typeof rec.description === 'string' ? rec.description : '').trim();
      if (!title) continue;
      const rawKind = String(rec.outcome || rec.kind || rec.type || 'win').toLowerCase();
      const outcome: 'win' | 'loss' = rawKind === 'loss' || rawKind === 'setback' ? 'loss' : 'win';
      const note = typeof rec.note === 'string' ? rec.note.trim() : '';
      const date = typeof rec.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.date) ? rec.date : today;
      items.push({ kind: 'outcome', id: `out-${items.length}`, requestId: '', checked: true, applied: false, title: title.slice(0, 120), outcome, note: note.slice(0, 400), date });
    }
  }

  return items;
}

// One write identity per account, conversation and suggestion. The backend
// checks the original payload on retries. Reopening a saved conversation must
// not generate a new identity or use the time of the review as the entry time.
async function identifyUpdates(rows: ExtractedUpdateItem[], previous: ExtractedUpdateItem[] | null,
  account: string, sourceId: string) {
  const result = new Map<string, ExtractedUpdateItem>();
  for (const row of rows) {
    if (row.kind === 'exercise') continue;
    const label = row.kind === 'meal' ? row.description.replace(/,?\s*(?:about|around)?\s*\d+\s*(?:k?cal(?:ories)?|g\s*(?:protein|carbs?|fat|fiber|sugar)).*$/i,'')
      : row.kind === 'weight' ? 'measurement' : row.outcome + ':' + row.title;
    const key = label.toLowerCase().replace(/\s+/g, ' ').replace(/[ .,:;!-]+$/, '').trim();
    const input = JSON.stringify(['cupcake-voice-update-v1', account, sourceId, row.kind, key || label]);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    const bytes = new Uint8Array(digest, 0, 16);
    bytes[6] = (bytes[6] & 15) | 128;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    const requestId = [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
    if (result.has(requestId)) continue;
    const prior = previous?.find(item => item.requestId === requestId);
    // Preserve the original intent after a lost response. A completed item
    // stays disabled even when another item failed in the same batch.
    result.set(requestId, prior && (prior.applied || prior.error || (prior.kind === 'meal' && prior.edited)) ? prior :
      {...row, id: requestId, requestId, checked: prior?.checked ?? row.checked});
  }
  return Array.from(result.values());
}

const allowMealEstimate = () => ACCOUNT_SESSIONS && (aiSharing?.allowed('meals') ?? true);
const cleanDescription = (text: string) => text.replace(/\s+/g, ' ').trim();
function itemSummary(item: ExtractedUpdateItem): { badge: string; title: string; detail: string } {
  switch (item.kind) {
    case 'meal': {
      const parts = [
        item.receipt ?? (item.total.calories != null ? `${Math.round(item.total.calories)} kcal` :
          (item.autoApplyEstimate ?? allowMealEstimate()) ? 'Calories unknown · saving requests an estimate' : 'Calories unknown · no estimate requested'),
        item.total.protein_g != null ? `${Math.round(item.total.protein_g)} g protein` : '',
        item.total.carbs_g != null ? `${Math.round(item.total.carbs_g)} g carbs` : '',
        item.total.fat_g != null ? `${Math.round(item.total.fat_g)} g fat` : '',
      ].filter(Boolean);
      return { badge: 'Meal', title: item.description, detail: parts.join(' · ') };
    }
    case 'weight':
      return { badge: 'Weight', title: `${item.weightLb.toFixed(1)} lb`, detail: 'Owner weigh-in' };
    case 'exercise':
      return { badge: 'Exercise', title: item.description, detail: [
        ...item.items.map(formatExerciseItem), item.minutes ? String(item.minutes)+' min' : '',
        burnedLabel(item.kcal), new Date(item.performedAt).toLocaleString(),
      ].filter(Boolean).join(' · ') };
    case 'outcome':
      return { badge: item.outcome === 'win' ? 'Win' : 'Setback', title: item.title, detail: item.note && item.note !== item.title ? item.note : item.date };
  }
}

async function applyItem(item: ExtractedUpdateItem): Promise<{area:DataArea; receipt?:string}> {
  switch (item.kind) {
    case 'meal': {
      const result = await libraryRequest<{matchesRequest?:boolean; meal?:{
        id:string; countedInTotals?: boolean; nutritionEstimateStatus?: string; total?: {calories?:number|null};
      }}>({
        action: 'food_manual_log',
        ...(item.autoApplyEstimate ? {autoApplyEstimate:true,descriptionEstimateId:item.requestId} : {}),
        ...(item.generateIllustration ? {generateIllustration:true} : {}),
        dedupeKey: item.requestId,
        confirmConsumed: true,
        description: cleanDescription(item.description),
        consumedAt: item.consumedAt,
        source: 'manual-entry',
        total: item.total,
      }, { foodGesture: true });
      if (result.matchesRequest === false) throw Error('This meal was saved differently. Check the food log before editing.');
      if (result.matchesRequest !== true || !result.meal?.id || result.meal.countedInTotals !== true) {
        throw Error('Meal save unconfirmed. Check Food log before retrying.');
      }
      const calories = finiteIn(result.meal.total?.calories, 0, 20000);
      const receipt = calories !== undefined ? `${Math.round(calories)} kcal` :
        result.meal.nutritionEstimateStatus === 'pending' ? 'Calorie estimate pending · see Food log' :
        result.meal.nutritionEstimateStatus === 'unavailable' ? 'Calorie estimate unavailable · see Food log' : 'Calories unknown';
      return {area:'food', receipt};
    }
    case 'weight':
      await libraryRequest({
        action: 'weight_add',
        requestId: item.requestId,
        value: item.weightLb,
        unit: 'lb',
        observedAt: item.observedAt,
        source: { type: 'owner-request', reference: `cupcake-web:${item.requestId}`, description: 'Extracted from voice transcript and confirmed by owner.' },
      });
      return {area:'weight'};
    case 'exercise':
      await saveVoiceExercise(libraryRequest,item);
      return {area:'exercise'};
    case 'outcome':
      await libraryRequest({
        action: 'outcome_record',
        id: item.requestId,
        date: item.date,
        title: item.title,
        outcome: item.outcome,
        note: item.note,
        source: { type: 'owner-request', reference: `cupcake-web:${item.requestId}`, description: 'Extracted from voice transcript and confirmed by owner.' },
        metrics: {},
      });
      return {area:'outcome'};
  }
}

/** 1-tap talk-to-update card: extracts meals, weight, exercise, and wins/setbacks from a transcript for confirmation before logging. */
export default function VoiceUpdatesCard({ transcriptText, sourceId, recordedAt, savedExercise, suppressExercise = false, suppressMeals, suppressWin, suppressLoss, settledActivities, onReviewWithAI, onApplied }: {
  transcriptText: string; sourceId: string; recordedAt: string|null; savedExercise?: SavedExercise; suppressExercise?: boolean; suppressMeals?: boolean; suppressWin?: boolean; suppressLoss?: boolean; settledActivities?: string[]; onReviewWithAI?: () => void; onApplied?: () => void;
}) {
  const trimmed = voiceUserSpeech(transcriptText);
  const [origin] = useState(sessionSnapshot);
  const current = () => !ACCOUNT_SESSIONS || (!!origin.identity && sessionSnapshot().generation === origin.generation
    && sessionSnapshot().identity?.account_id === origin.identity.account_id);
  const [extracting, setExtracting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [items, setItems] = useState<ExtractedUpdateItem[] | null>(null);
  const [sourceMode, setSourceMode] = useState<'ai' | 'local' | null>(null);
  const [status, setStatus] = useState('');

  if (!trimmed) return null;

  const extract = async () => {
    if (extracting || applying || !current()) return;
    const stamp = validIso(recordedAt);
    if (!sourceId || !stamp) {
      setStatus('This conversation has no verified time. Use the log to choose when it happened.');
      return;
    }
    const at = Date.parse(stamp);
    setExtracting(true);
    setStatus('');
    let parsed: ExtractedUpdateItem[] = [];
    let mode: 'ai' | 'local' = 'local';
    let exercises: unknown[]|undefined;
    if (ACCOUNT_SESSIONS) {
      try {
        const res = await accountData<RawExtractResponse>({ action: 'voice_extract_updates', text: trimmed.slice(0, 16000) });
        parsed = normalizeServerExtract(res, at);
        exercises = Array.isArray(res.exercises) ? res.exercises : [];
        mode = 'ai';
      } catch {
        parsed = extractUpdatesLocally(trimmed, at);
        mode = 'local';
      }
    } else {
      parsed = extractUpdatesLocally(trimmed, at);
    }
    try {
      parsed = await identifyUpdates(parsed, items, origin.identity?.account_id ?? 'legacy', sourceId);
      const drafts = await voiceExerciseDrafts(trimmed,sourceId,recordedAt,exercises);
      for (const draft of drafts) {
        // The call parser owns all rep candidates, including ones it has
        // already settled. Independent cardio clauses still belong here.
        if (suppressExercise && draft.items.length) continue;
        const applied = items?.some(row => row.applied && row.requestId===draft.requestId) ?? false;
        parsed.push({kind:'exercise',id:draft.requestId,...draft,checked:!applied,applied});
      }
    } catch {
      setStatus('Update review is unavailable. Nothing was saved.');
      setExtracting(false);
      return;
    }
    if (!current()) { setExtracting(false); return; }
    setItems(parsed);
    setSourceMode(mode);
    if (!parsed.length) setStatus('No meal, weight, exercise, or win/setback updates detected in this transcript.');
    setExtracting(false);
  };

  const toggle = (id: string) => {
    setItems(current => current ? current.map(item => item.id === id && !item.applied ? { ...item, checked: !item.checked } : item) : null);
  };

  // A verified receipt can arrive after the suggestions are displayed.
  const alreadySaved = (item: ExtractedUpdateItem) =>
    (item.kind === 'meal' && suppressMeals) ||
    (item.kind === 'outcome' && (item.outcome === 'win' ? suppressWin : suppressLoss)) ||
    (item.kind === 'exercise' && ((suppressExercise && item.items.length > 0) ||
      // A superseded rep count can differ from the corrected, saved count.
      item.items.some(set => settledActivities?.includes(set.activity)) || matchesSavedExercise(item,savedExercise)));
  const visible = items?.filter(item => !alreadySaved(item));
  const pendingChecked = visible?.filter(item => item.checked && !item.applied) ?? [];

  const invalidMeal = pendingChecked.some(item => item.kind === 'meal' && !cleanDescription(item.description));
  const editFood = (id:string, description:string) => {
    // Keep the original call suggestion's identity. A retry must never create a second meal.
    setItems(rows => rows?.map(row => row.kind === 'meal' && row.id === id && !row.applied && !row.error
      ? {...row, description, edited:true} : row) ?? null);
  };

  const applyChecked = async () => {
    if (!items || applying || extracting || !pendingChecked.length || invalidMeal) return;
    setApplying(true);
    setStatus('');
    const changedAreas = new Set<DataArea>();
    let okCount = 0;
    const labels: string[] = [];
    const next: ExtractedUpdateItem[] = [];

    for (const item of items) {
      if (!current()) {
        setItems(null);
        setStatus('Your account changed. Reopen the saved conversation to check its status.');
        setApplying(false);
        return;
      }
      if (!item.checked || item.applied || alreadySaved(item)) {
        next.push(item);
        continue;
      }
      // Capture the original choice once. Retries must never add AI work to
      // an existing manual save or silently change an uncertain request.
      const allowMealAI = allowMealEstimate();
      const intent = item.kind === 'meal' && item.generateIllustration === undefined
        ? {...item, autoApplyEstimate:allowMealAI && item.total.calories==null,
          generateIllustration:allowMealAI && readLab('custom-meal-illustrations')} : item;
      try {
        const {area, receipt} = await applyItem(intent);
        changedAreas.add(area);
        okCount++;
        labels.push(itemSummary(item).badge);
        next.push({ ...item, applied: true, error: undefined, ...(item.kind === 'meal' ? {receipt} : {}) });
      } catch (err) {
        next.push({ ...intent, error: err instanceof Error ? err.message : 'Could not save this update.' });
      }
    }

    if (!current()) { setApplying(false); return; }
    setItems(next);
    changedAreas.forEach(area => notifyDataChanged(area));
    if (okCount > 0) {
      onApplied?.();
      const uniqueLabels = Array.from(new Set(labels)).join(', ');
      const failedCount = pendingChecked.length - okCount;
      setStatus(failedCount > 0
        ? `Logged ${okCount} ${okCount === 1 ? 'update' : 'updates'} (${uniqueLabels}); ${failedCount} failed — retry above.`
        : `Logged ${okCount} ${okCount === 1 ? 'update' : 'updates'} (${uniqueLabels}).`);
    } else {
      setStatus('Could not save the selected updates. Check your connection and try again.');
    }
    setApplying(false);
  };

  return <section className="nx-voice-updates" aria-label="Extract updates from transcript">
    <div className="nx-voice-updates-head">
      {sourceMode && <div>
        <strong>Updates from this talk</strong>
        <small>{sourceMode === 'ai' ? 'Transcript suggestions' : 'Local scan'} · Review before saving</small>
      </div>}
      <button type="button" className="nx-voice-updates-scan" disabled={extracting || applying} onClick={() => void extract()}>
        {extracting ? <><Loader2 size={14} className="cc-spin" aria-hidden="true" /> Scanning…</> : <><Sparkles size={14} aria-hidden="true" /> {items ? 'Re-scan' : 'Find updates to review'}</>}
      </button>
    </div>

    {onReviewWithAI && !items && !extracting && <button type="button" className="cc-text-button"
      onClick={onReviewWithAI}>More options for food and other activities</button>}
    {items?.some(alreadySaved) && <p role="status">{suppressMeals || suppressWin || suppressLoss || settledActivities?.length
      ? 'Updates already saved from this call are excluded.'
      : suppressExercise
      ? 'Workouts are reviewed separately for this call.'
      : 'The workout already logged from this call is excluded.'}</p>}
    {visible && visible.length > 0 && <ul className="nx-voice-updates-list">
      {visible.map(item => {
        const info = itemSummary(item);
        return <li key={item.id} className={`${item.applied ? 'is-applied' : ''} ${item.error ? 'has-error' : ''}`}>
          <label>
            <input type="checkbox" checked={item.checked} disabled={item.applied || applying || extracting} onChange={() => toggle(item.id)} />
            <span className="nx-voice-update-body">
              <span className="nx-voice-update-top">
                <em className={`nx-voice-tag is-${item.kind}`}>{info.badge}</em>
                <strong>{info.title}</strong>
                {item.applied && <span className="nx-voice-done"><Check size={12} aria-hidden="true" /> Logged</span>}
              </span>
              <small>{info.detail}</small>
              {item.error && <small role="alert" className="nx-voice-update-err">{item.error}</small>}
            </span>
          </label>
          {item.kind === 'meal' && !item.applied && !item.error && !Object.keys(item.total).length &&
            <details style={{padding:'0 11px 10px'}}>
              <summary className="cc-text-button">Edit food and portion</summary>
              <p className="cc-small">Keep only what belongs in this meal. Other details stay in the transcript.</p>
              <textarea aria-label="Food and portion" rows={2} maxLength={300} value={item.description}
                style={{width:'100%', boxSizing:'border-box', fontSize:16}}
                disabled={applying || extracting} onChange={e => editFood(item.id, e.currentTarget.value)} />
            </details>}
        </li>;
      })}
    </ul>}

    {pendingChecked.length > 0 && <div className="nx-voice-updates-foot">
      {invalidMeal && <p role="alert">Enter the food or uncheck the meal.</p>}
      <button type="button" className="cc-primary" disabled={applying || extracting || invalidMeal} onClick={() => void applyChecked()}>
        {applying ? 'Applying…' : `Apply checked updates (${pendingChecked.length})`}
      </button>
    </div>}

    {status && <p role="status" className="nx-voice-updates-status">{status}</p>}
  </section>;
}
