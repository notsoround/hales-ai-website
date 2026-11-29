import { useEffect, useRef, useState } from 'react';
import { accountData } from './accountSession';
import { clockBody } from './mealClockActivityData';
import { addDays, nutritionDay, nutritionDayStart } from './nutritionModel';
import { activityLabels, maintenanceEstimate, type EstimateInputs } from './maintenanceEstimate';
import './maintenance-estimator.css';

type Profile = { age?: number; height_in?: number; sex?: string };
const empty: EstimateInputs = { age: '', heightIn: '', weightLb: '', sex: '', activity: '' };
const reference = 'https://www.canada.ca/en/health-canada/services/food-nutrition/healthy-eating/dietary-reference-intakes/tables/equations-estimate-energy-requirement.html';

function EstimateFields({ onUse }: { onUse: (value: number) => void }) {
  const [fields, setFields] = useState(empty);
  const [reading, setReading] = useState(true);
  const edited = useRef(new Set<keyof EstimateInputs>());
  useEffect(() => {
    const abort = new AbortController();
    const now = Date.now(), today = nutritionDay(new Date(now));
    const start = new Date(nutritionDayStart(addDays(today, -30))).toISOString();
    void Promise.allSettled([
      accountData<{ plan?: { profile?: Profile } }>({ action: 'coach_plan_get' }, abort.signal),
      accountData<{ measurements: Parameters<typeof clockBody>[2] }>({ action: 'weight_list', start, end: new Date(now).toISOString(), limit: 1 }, abort.signal),
      accountData<{ checkins: Parameters<typeof clockBody>[1] }>({ action: 'body_checkin_list' }, abort.signal),
    ]).then(([plan, weights, body]) => {
      if (abort.signal.aborted) return;
      const profile = plan.status === 'fulfilled' ? plan.value.plan?.profile : undefined;
      const checkins = body.status === 'fulfilled' && Array.isArray(body.value.checkins) ? body.value.checkins : [];
      const measurements = weights.status === 'fulfilled' && Array.isArray(weights.value.measurements) ? weights.value.measurements : [];
      const { weightKg } = clockBody(now, checkins, measurements);
      const saved: Partial<EstimateInputs> = {};
      if (Number.isFinite(profile?.age)) saved.age = String(profile?.age);
      if (Number.isFinite(profile?.height_in)) saved.heightIn = String(profile?.height_in);
      if (profile?.sex === 'male' || profile?.sex === 'female') saved.sex = profile.sex;
      if (weightKg !== null) saved.weightLb = String(Math.round(weightKg / 0.45359237 * 10) / 10);
      setFields(current => {
        const next = { ...current };
        for (const key of Object.keys(saved) as (keyof EstimateInputs)[]) {
          if (!edited.current.has(key)) next[key] = saved[key]!;
        }
        return next;
      });
      setReading(false);
    });
    return () => abort.abort();
  }, []);
  function update(key: keyof EstimateInputs, value: string) {
    edited.current.add(key);
    setFields(previous => ({ ...previous, [key]: value }));
  }
  const height = Number(fields.heightIn), kcal = maintenanceEstimate(fields);
  return <>
    <p>Review your measurements and choose your usual activity across the week. For adults 19 and older, outside pregnancy and breastfeeding.</p>
    {reading && <p role="status">Checking your saved measurements…</p>}
    <div className="cc-maintenance-fields">
      <label>Height (in){height >= 40 && height <= 100 && <small> {Math.floor(height / 12)}′ {+(height % 12).toFixed(1)}″</small>}
        <input type="number" inputMode="decimal" min="40" max="100" step="any" value={fields.heightIn} onChange={e => update('heightIn', e.target.value)} /></label>
      <label>Weight (lb)<input type="number" inputMode="decimal" min="1" step="any" value={fields.weightLb} onChange={e => update('weightLb', e.target.value)} /></label>
      <label>Age (years)<input type="number" inputMode="numeric" min="19" max="120" value={fields.age} onChange={e => update('age', e.target.value)} /></label>
      <label>Sex used by equation<select value={fields.sex} onChange={e => update('sex', e.target.value)}><option value="">Choose</option><option value="female">Female</option><option value="male">Male</option></select></label>
      <label className="cc-maintenance-wide">Usual activity<select value={fields.activity} onChange={e => update('activity', e.target.value)}><option value="">Choose activity</option>{Object.entries(activityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    </div>
    {kcal !== null && <div className="cc-maintenance-result">
      <output aria-live="polite">≈ {kcal.toLocaleString()} kcal/day to maintain weight</output>
      <button type="button" className="cc-secondary" onClick={() => onUse(kcal)}>Use this estimate</button>
    </div>}
    <p><a href={reference} target="_blank" rel="noreferrer">How the estimate is calculated</a></p>
  </>;
}

export function MaintenanceEstimator({ onUse }: { onUse: (value: number) => void }) {
  const [open, setOpen] = useState(false);
  return <details className="cc-maintenance-estimator" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Estimate daily burn from my measurements</summary>
    {open && <EstimateFields onUse={value => { onUse(value); setOpen(false); }}/>}
  </details>;
}
