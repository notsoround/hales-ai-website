import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, ExternalLink, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { libraryRequest, saveFile, safeFilename, type Source } from './library';
import AnswerText from './AnswerText';
import { textPreview } from './presentationText';
import { ACCOUNT_SESSIONS } from './accountMode';
import { ReadAloudButton } from './ReadAloudButton';
import './planning.css';

type Candidate = { id: string; title: string; createdAt: string; kind?: string };
type Closeout = { id?: string; date: string; reply: string; model?: string; sources?: Source[]; coverage?: { selectedSourceIds?: string[]; representedSourceIds?: string[]; inputCharacters?: number; inputLimitCharacters?: number; cautions?: string[] } | string; createdAt?: string; mode?: string };
type DecisionType = 'decision' | 'commitment' | 'question' | 'priority';
type DecisionStatus = 'open' | 'done' | 'dismissed';
type Decision = { id?: string; text: string; type: DecisionType; status: DecisionStatus; sourceIds?: string[]; createdAt?: string; updatedAt?: string };

const MAX_SOURCES = 12;
const decisionTypes: DecisionType[] = ['decision', 'commitment', 'question', 'priority'];

function chicagoDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function asError(error: unknown) { return error instanceof Error ? error.message : 'Cupcake could not complete that request. Try again.'; }
function sourceLabel(source: Source) { return source.title || source.documentId || source.id || 'Source'; }

export default function PlanningWorkspace({ active, onWork }: { active: boolean; onWork?: (busy: boolean) => void }) {
  const [date, setDate] = useState(chicagoDate);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [closeout, setCloseout] = useState<Closeout | null>(null);
  const [savedCloseouts, setSavedCloseouts] = useState<Closeout[]>([]);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [decisionText, setDecisionText] = useState('');
  const [decisionType, setDecisionType] = useState<DecisionType>('decision');
  const [decisionSources, setDecisionSources] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [savingDecision, setSavingDecision] = useState(false);
  const [error, setError] = useState('');
  const [decisionsLoaded, setDecisionsLoaded] = useState(false);
  const [notice, setNotice] = useState('');
  const requestGeneration = useRef(0);

  const busy = loading || generating || savingDecision;
  const working = generating || savingDecision;
  useEffect(() => { onWork?.(working); }, [working, onWork]);

  const refresh = useCallback(async (nextDate = date) => {
    const generation = ++requestGeneration.current;
    setLoading(true); setError(''); setNotice(''); setCandidates(null); setSelectedIds([]); setCloseout(null); setDecisionsLoaded(false);
    try {
      if (ACCOUNT_SESSIONS) {
        const [saved, decisions] = await Promise.allSettled([
          libraryRequest<{ analyses?: Closeout[]; closeouts?: Closeout[] }>({ action: 'analysis_list' }),
          libraryRequest<{ decisions: Decision[] }>({ action: 'decision_list' }),
        ]);
        if (generation !== requestGeneration.current) return;
        const failures: string[] = [];
        if (saved.status === 'fulfilled') setSavedCloseouts((saved.value.closeouts || saved.value.analyses || []).filter(item => item.mode === 'closeout'));
        else failures.push('Saved closeouts could not be loaded. ' + asError(saved.reason));
        if (decisions.status === 'fulfilled') { setDecisions(decisions.value.decisions || []); setDecisionsLoaded(true); }
        else failures.push('Saved decisions could not be loaded. ' + asError(decisions.reason));
        setError(failures.join(' '));
        return;
      }
      const [preview, saved, decisionResponse] = await Promise.all([
        libraryRequest<{ candidates: Candidate[]; date: string; note?: string }>({ action: 'closeout_preview', date: nextDate }),
        libraryRequest<{ analyses?: Closeout[]; closeouts?: Closeout[] }>({ action: 'analysis_list', mode: 'closeout' }),
        libraryRequest<{ decisions: Decision[] }>({ action: 'decision_list' }),
      ]);
      if (generation !== requestGeneration.current) return;
      setCandidates(preview.candidates || []);
      setSavedCloseouts((saved.closeouts || saved.analyses || []).filter(item => item.mode === 'closeout'));
      setDecisions(decisionResponse.decisions || []); setDecisionsLoaded(true);
    } catch (e) {
      if (generation === requestGeneration.current) setError(asError(e));
    } finally { if (generation === requestGeneration.current) setLoading(false); }
  }, [date]);

  useEffect(() => { if (active) void refresh(); }, [active, refresh]);

  const closeoutSources = closeout?.sources || [];

  function toggleSource(id: string, target: 'closeout' | 'decision') {
    if (busy) return;
    if (target === 'decision') { setDecisionSources(current => current.includes(id) ? current.filter(item => item !== id) : current.length >= MAX_SOURCES ? current : [...current, id]); return; }
    setSelectedIds(current => current.includes(id) ? current.filter(item => item !== id) : current.length >= MAX_SOURCES ? current : [...current, id]);
  }

  async function generateCloseout() {
    if (ACCOUNT_SESSIONS || !selectedIds.length || busy) return;
    setGenerating(true); setError(''); setNotice('');
    try {
      const response = await libraryRequest<{ closeout: Closeout }>({ action: 'closeout_generate', date, documentIds: selectedIds.slice(0, MAX_SOURCES) });
      setCloseout(response.closeout); setNotice('Daily closeout ready. Review it before you act on anything.');
      const saved = await libraryRequest<{ analyses?: Closeout[]; closeouts?: Closeout[] }>({ action: 'analysis_list', mode: 'closeout' });
      setSavedCloseouts((saved.closeouts || saved.analyses || []).filter(item => item.mode === 'closeout'));
    } catch (e) { setError(asError(e)); } finally { setGenerating(false); }
  }

  async function reloadCloseout(id: string) {
    if (busy) return;
    setLoading(true); setError('');
    try { const response = await libraryRequest<{ analysis?: Closeout; closeout?: Closeout }>({ action: 'analysis_get', id, ...(!ACCOUNT_SESSIONS ? { mode: 'closeout' } : {}) }); setCloseout(response.closeout || response.analysis || null); }
    catch (e) { setError(asError(e)); } finally { setLoading(false); }
  }

  async function saveDecision(status: DecisionStatus = 'open', existing?: Decision) {
    const text = (existing?.text ?? decisionText).trim(); if (ACCOUNT_SESSIONS || !text || busy) return;
    setSavingDecision(true); setError(''); setNotice('');
    try {
      const response = await libraryRequest<{ decision: Decision }>({ action: 'decision_save', id: existing?.id, text, type: existing?.type || decisionType, status, sourceIds: existing?.sourceIds || decisionSources });
      setDecisions(current => existing?.id ? current.map(item => item.id === existing.id ? response.decision : item) : [response.decision, ...current]);
      if (!existing) { setDecisionText(''); setDecisionSources([]); }
      setNotice(status === 'open' ? 'Decision saved for your review.' : `Marked ${status}.`);
    } catch (e) { setError(asError(e)); } finally { setSavingDecision(false); }
  }

  function exportCloseout() {
    if (!closeout) return;
    const sourceLines = closeoutSources.length ? `\n\nSources\n${closeoutSources.map(source => `- ${sourceLabel(source)}${source.url ? `: ${source.url}` : ''}`).join('\n')}` : '';
    const coverage = typeof closeout.coverage === 'string' ? closeout.coverage : closeout.coverage?.cautions?.join('; ');
    saveFile(`# Daily closeout — ${closeout.date}\n\n${closeout.reply}${closeout.model ? `\n\nModel: ${closeout.model}` : ''}${coverage ? `\nCoverage: ${coverage}` : ''}${sourceLines}\n`, safeFilename(`Cupcake closeout ${closeout.date}`) + '.md');
  }

  function changeDate(nextDate: string) {
    requestGeneration.current += 1;
    setDate(nextDate); setCandidates(null); setSelectedIds([]); setDecisionSources([]); setCloseout(null); setError(''); setNotice('');
  }

  return <div className="cc-planning-workspace">
    <div className="cc-heading-row"><div><span className="cc-eyebrow">TODAY REVIEW</span><h2>Review your day.</h2></div><button className="cc-secondary" aria-label="Refresh today review" disabled={busy} onClick={() => void refresh()}><RefreshCw className={loading ? 'cc-spin' : ''} size={18} /></button></div>
    <p className="cc-muted">{ACCOUNT_SESSIONS ? 'Review saved closeouts and decisions from this account. New closeouts and decision changes are not available for account sign-in yet.' : 'Select the sources for this day, review each closeout stage, and record the decisions you want to keep.'}</p>
    {error && <div role="alert" className="cc-error">{error}<button onClick={() => setError('')} aria-label="Dismiss planning error"><X size={16} /></button></div>}
    {notice && <div className="cc-notice" role="status"><Check size={18} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss confirmation"><X size={16} /></button></div>}

    {!ACCOUNT_SESSIONS && <section className="cc-card cc-planning-card"><div className="cc-heading-row"><div><span className="cc-eyebrow">DAILY CLOSEOUT</span><h3>What happened on</h3></div><label className="cc-date-label"><span className="sr-only">Closeout date</span><input type="date" value={date} disabled={busy || ACCOUNT_SESSIONS} onChange={event => changeDate(event.target.value)} /></label></div>
      <p className="cc-muted cc-small">{ACCOUNT_SESSIONS ? 'Selecting sources and generating a new daily closeout are not available for account sign-in yet. Saved closeouts remain available below.' : 'Candidates are matched by upload/import date. Meeting date is not used here.'}</p>
      {ACCOUNT_SESSIONS ? null : loading && !candidates ? <p className="cc-thinking"><Loader2 className="cc-spin" size={17} />Finding conversations for this date…</p> : candidates?.length ? <>
        <div className="cc-planning-candidates">{candidates.map(candidate => { const chosen = selectedIds.includes(candidate.id); return <label className={`cc-planning-candidate ${chosen ? 'is-selected' : ''}`} key={candidate.id}><input type="checkbox" disabled={busy} checked={chosen} onChange={() => toggleSource(candidate.id, 'closeout')} /><span><strong>{candidate.title}</strong><small>{candidate.kind || 'Conversation'} · {new Date(candidate.createdAt).toLocaleString()}</small>{chosen && <em className="cc-selected-flag">Selected</em>}</span></label>; })}</div>
        <div className="cc-action-row"><span className="cc-muted cc-small">{selectedIds.length}/{MAX_SOURCES} selected</span><button type="button" className="cc-text-button" disabled={busy} onClick={() => setSelectedIds(candidates.slice(0, MAX_SOURCES).map(candidate => candidate.id))}>Select all from this day</button><button type="button" className="cc-text-button" disabled={busy || !selectedIds.length} onClick={() => setSelectedIds([])}>Clear</button><button className="cc-primary" disabled={!selectedIds.length || busy} onClick={() => void generateCloseout()}>{generating ? <Loader2 className="cc-spin" size={17} /> : <Sparkles size={17} />}Generate closeout</button></div>
      </> : <p className="cc-muted">No uploaded or imported conversations match this date. Choose another day or add a source first.</p>}
    </section>}

    {closeout && <section className="cc-card cc-planning-result"><div className="cc-heading-row"><div><span className="cc-eyebrow">AI SYNTHESIS · REVIEW FIRST</span><h3>{closeout.date} closeout</h3></div><button className="cc-secondary" disabled={busy} onClick={exportCloseout}><Download size={16} />Download</button></div><ReadAloudButton text={closeout.reply} label="Play closeout" /><AnswerText text={closeout.reply}/>{closeoutSources.length > 0 && <div className="cc-planning-sources"><strong>Sources</strong>{closeoutSources.map((source, index) => <a key={`${source.id || source.documentId || index}`} href={source.url || (source.documentId ? `?document=${encodeURIComponent(source.documentId)}` : '#')} target={source.url ? '_blank' : undefined} rel={source.url ? 'noreferrer' : undefined}><ExternalLink size={14} />{sourceLabel(source)}</a>)}</div>}<small className="cc-muted">{closeout.model ? `Model: ${closeout.model}` : ''}{typeof closeout.coverage === 'string' ? ` · ${closeout.coverage}` : closeout.coverage?.cautions?.length ? ` · ${closeout.coverage.cautions.join('; ')}` : ''}</small></section>}

    {savedCloseouts.length > 0 && <section className="cc-card"><div className="cc-heading-row"><h3>Saved closeouts</h3><span className="cc-muted cc-small">Reload a prior synthesis</span></div><div className="cc-planning-saved">{savedCloseouts.map(saved => <button key={saved.id || `${saved.date}-${saved.createdAt}`} disabled={busy} onClick={() => saved.id && void reloadCloseout(saved.id)}><strong>{saved.date}</strong><span>{textPreview(saved.reply,100)}</span></button>)}</div></section>}

    <section className="cc-card cc-planning-decisions"><span className="cc-eyebrow">REVIEWED DECISIONS</span><h3>What are you carrying forward?</h3><p className="cc-muted">{ACCOUNT_SESSIONS ? 'Saved decisions are read-only for account sign-in. Creating, completing and dismissing decisions are not available yet.' : 'Cupcake will not turn suggestions into commitments. Write and review each item yourself.'}</p>{!ACCOUNT_SESSIONS && <><label className="cc-label">Decision, commitment, question, or priority<textarea disabled={busy || ACCOUNT_SESSIONS} value={decisionText} maxLength={2000} rows={3} onChange={event => setDecisionText(event.target.value)} placeholder="I will… / We decided… / I need to answer…" /></label><label className="cc-label">Decision type<select disabled={busy || ACCOUNT_SESSIONS} aria-label="Decision type" value={decisionType} onChange={event => setDecisionType(event.target.value as DecisionType)}>{decisionTypes.map(type => <option key={type} value={type}>{type}</option>)}</select></label><div className="cc-action-row"><button className="cc-primary" disabled={ACCOUNT_SESSIONS || !decisionText.trim() || busy} onClick={() => void saveDecision()}>{savingDecision ? <Loader2 className="cc-spin" size={17} /> : <Check size={17} />}Save decision</button></div>{candidates?.length ? <div className="cc-planning-source-picker"><span className="cc-muted cc-small">Link sources (optional)</span>{candidates.map(candidate => <label key={`decision-${candidate.id}`}><input type="checkbox" disabled={busy} checked={decisionSources.includes(candidate.id)} onChange={() => toggleSource(candidate.id, 'decision')} />{candidate.title}</label>)}</div> : null}
      </>}<div className="cc-planning-decision-list">{decisions.length ? decisions.map(decision => <article key={decision.id || decision.text}><div><span className="cc-kind">{decision.type} · {decision.status}</span><p>{decision.text}</p></div><div className="cc-action-row"><button className="cc-text-button" disabled={ACCOUNT_SESSIONS || busy || decision.status === 'done'} onClick={() => void saveDecision('done', decision)}>Done</button><button className="cc-text-button" disabled={ACCOUNT_SESSIONS || busy || decision.status === 'dismissed'} onClick={() => void saveDecision('dismissed', decision)}>Dismiss</button>{decision.status !== 'open' && <button className="cc-text-button" disabled={ACCOUNT_SESSIONS || busy} onClick={() => void saveDecision('open', decision)}>Reopen</button>}</div></article>) : <p className="cc-muted">{loading ? 'Loading saved decisions…' : decisionsLoaded ? 'No saved decisions yet.' : 'Saved decisions could not be loaded. Refresh to try again.'}</p>}</div>
    </section>
  </div>;
}
