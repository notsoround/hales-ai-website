import GuidedSetup from '../../../../components/cupcake/onboarding/GuidedSetup';
import { coachOpening, selectedCoach, targetTab, todayTone, type TodayTone } from '../../../../components/cupcake/onboarding/model';
import { AccountIntake } from '../../../../components/cupcake/AccountIntake';
import { useAccountIntake } from '../../../../components/cupcake/useAccountIntake';
import { AccountTimeWorkspace } from '../../../../components/cupcake/AccountTimeWorkspace';
import { useAccountCamera } from '../../../../components/cupcake/accountCameraContext';
import { AccountMenu, QuickNoteButton } from '../../../../components/cupcake/AccountMenu';
import type { LiveVoiceQuoteState, VoiceSession } from '../../../../components/cupcake/accountVoice';
import { feedRequest, feedCoverage, phoneOutcomesAvailable } from '../../../../components/cupcake/feedApi';
import { personalAssistantName, useAssistantDocumentBrand } from '../../../../components/cupcake/assistantBrand';
import { AccountControls, AccountSessionGate } from '../../../../components/cupcake/AccountSessionGate';
import { PhoneContactSettings } from '../../../../components/cupcake/PhoneContact';
import { MeetCupcake } from '../../../../components/cupcake/MeetCupcake';
import CupcakeSettings, { SettingsGroup } from '../../../../components/cupcake/CupcakeSettings';
import { AccountSelfExport } from '../../../../components/cupcake/AccountSelfExport';
import { AccountClosureControls } from '../../../../components/cupcake/AccountClosureControls';
import { AccountCoachView } from '../../../../components/cupcake/AccountCoachView';
import { accountControl, sessionSnapshot, type AccountIdentity } from '../../../../components/cupcake/accountSession';
import { CUPCAKE_ACCOUNT_INSTALL_ICON, CUPCAKE_LAUNCH_ICON, useAccountInstallMetadata } from '../../../../components/cupcake/accountInstall';
import { cue, useFeedbackSession } from '../../../../components/cupcake/feedback';
import { nutritionDay } from '../../../../components/cupcake/nutritionModel';
import { useBackClose, useScreenAwake } from '../../../../components/cupcake/nativeFeel';
import { ConnectionNotice } from '../../../../components/cupcake/ConnectionNotice';
import { appConfirm } from '../../../../components/cupcake/appConfirm';
import { AccountInstallInstructions } from '../../../../components/cupcake/AccountInstallInstructions';
import { AccountAppleHealth } from '../../../../components/cupcake/AccountAppleHealth';
import { readDeviceChoice, saveDeviceChoice, type DeviceChoice } from '../../../../components/cupcake/accountDeviceChoice';
import { useSimpleToday } from '../../../../components/cupcake/todayGuidancePreference';
import AccountHealthSyncCard from '../../../../components/cupcake/AccountHealthSyncCard';
import { ACCOUNT_SESSIONS, ACCOUNT_UNAVAILABLE, CUPCAKE_ENTRY, privateFetch as fetch } from '../../../../components/cupcake/accountMode';
import { personalStorage } from '../../../../components/cupcake/personalStorage';
import {loadWeightPage,normalizeWeightMeasurements,resolveHeadlineWeight,weightProvenanceLabel,type WeightPage} from '../../../../components/cupcake/weightApi';
import type {Body} from '../../../../components/cupcake/robyn/viewerApi';
import {weightTime} from '../../../../components/cupcake/weightHistoryModel';
import {QuickReset} from '../../../../components/cupcake/QuickReset';
import {QuickChat} from '../../../../components/cupcake/QuickChat';
import { MEAL_LOGGED_EVENT, useDataChanged } from '../../../../components/cupcake/dataChanges';
import {SavedThinkingSection} from '../../../../components/cupcake/LibraryWorkspace';
// CupcakeGPT — Matt's AI accountability app
// Chat + food-photo calorie tracking + live feed + week view.
// Talks to n8n webhooks on automate.hales.ai (CORS-enabled).

import CompactVoiceOrb from '../../../../components/cupcake/CompactVoiceOrb';
import { takeWidgetScoreLaunch, type ScoreShortcut } from '../../../../components/cupcake/widgetScoreSync';
import { accountShortcut } from '../../../../components/cupcake/widgetProof';
import { NoteShortcut } from '../../../../components/cupcake/WidgetEntry';
import { QuickLogCapture } from '../../../../components/cupcake/QuickLogCapture';
import { AccountNavigation } from '../../../../components/cupcake/AccountNavigation';
import { createVoiceStartIntent, type VoiceStartIntent } from '../../../../components/cupcake/accountVoiceStartIntent';
import CupcakeStudio from '../../../../components/cupcake/CupcakeStudio';
import { BodyAssessmentCard } from '../../../../components/cupcake/assessment/BodyAssessmentCard';
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
// framer-motion intentionally not used: tab switches must render instantly and
// never depend on rAF (which throttles/freezes in backgrounded webviews).
import {
  Home, MessageCircle, Camera, ArrowLeft, Mic, Volume2, VolumeX, Loader2, Headphones, Library, LockKeyhole, Lightbulb, Dumbbell, Minus,
} from 'lucide-react';
import { Timeline } from '../../../../components/cupcake/TodayPulse';
import { SavesHero } from '../../../../components/cupcake/SavesCard';
import { AssistantShell, type AssistantMode } from '../../../../components/cupcake/AssistantShell';
import { coachDisplay, coachImage, launchGuide, type CoachPicker } from '../../../../components/cupcake/coachDisplay';
import { detectPlatform } from '../../../../components/cupcake/accountDeviceChoice';
import { usePortrait } from '../../../../components/cupcake/assistantArtwork';
import { AssistantPortrait, AssistantAppearanceSettings } from '../../../../components/cupcake/AssistantPersona';
import { useAssistantAppearance } from '../../../../components/cupcake/assistantAppearance';
import '../../../../components/cupcake/assistant-appearance.css';
import { SectionBoundary } from '../../../../components/cupcake/SectionBoundary';
import type { PulseItem } from '../../../../components/cupcake/pulseModel';
import { exerciseTimelineItems, mergeTimelineItems } from '../../../../components/cupcake/exerciseTimeline';
import { SignalSheet } from '../../../../components/cupcake/SignalSheet';
import { FeedDashboard, SignalDetail, type DashboardEntry, type DashboardRange, type DashboardStats, type FoodMeal } from '../../../../components/cupcake/DashboardView';
import { TALK_SEED_KEY, talkSeedFromIntervention } from '../../../../components/cupcake/dashboardModel';
import { libraryRequest, openLibraryReceipts } from '../../../../components/cupcake/library';
import { LibraryApprovalCancelled } from '../../../../components/cupcake/libraryApproval';
import { MealTimeInput } from '../../../../components/cupcake/MealTimeInput';
import { SavedMealDialog } from '../../../../components/cupcake/SavedMealDialog';
import { AccountManualMeal } from '../../../../components/cupcake/AccountManualMeal';
import { AccountPhotoMeal } from '../../../../components/cupcake/AccountPhotoMeal';
import { prepareFoodImage } from '../../../../components/cupcake/prepareFoodImage';
import { AccountFoodSections } from '../../../../components/cupcake/AccountFoodSections';
import { AccountLabsSettings } from '../../../../components/cupcake/AccountLabsSettings';
import { AccountWorkoutPlan } from '../../../../components/cupcake/AccountWorkoutPlan';
import { NutritionTodayCard, NutritionWorkspace } from '../../../../components/cupcake/NutritionWorkspace';
import { useNutritionData } from '../../../../components/cupcake/nutritionApi';
import { MealDialog } from '../../../../components/cupcake/MealDialog';
import { AppUpdateNotice } from '../../../../components/cupcake/AppUpdateNotice';
import { PRIVATE_ACCESS_STORAGE, readPrivateAccess, savePrivateAccess, clearPrivateAccess, privateAccessHeaders } from '../../../../components/cupcake/privateAccess';
import { TodayEnergy, useTodayExercise } from '../../../../components/cupcake/TodayEnergy';
import { AccentHeatToggle } from '../../../../components/cupcake/AccentHeatToggle';
import { useAccentHeat } from '../../../../components/cupcake/useAccentHeat';
import { useAccountScheme } from '../../../../components/cupcake/accountScheme';
import { AccountSchemeSettings } from '../../../../components/cupcake/AccountSchemeSettings';
import { useCupcakeViewport } from '../../../../components/cupcake/useCupcakeViewport';
import { ToneIcon } from '../../../../components/cupcake/design/ToneIcon';
import { Sparkline } from '../../../../components/cupcake/design/Visuals';
import '../../../../components/cupcake/design/tokens.css';
import '../../../../components/cupcake/design/cupcake-theme.css';
import '../../../../components/cupcake/pulse.css';
import '../../../../components/cupcake/account-shell.css';
import '../../../../components/cupcake/account-today.css';
import '../../../../components/cupcake/account-food.css';
import '../../../../components/cupcake/account-reports.css';
import '../../../../components/cupcake/account-base.css';
import '../../../../components/cupcake/noir/account-noir.css';
import '../../../../components/cupcake/noir/noir-light.generated.css';
import '../../../../components/cupcake/noir/noir-light.css';
import { queueAccountMealPhoto, requestFoodCamera } from '../../../../components/cupcake/accountMealPhotoHandoff';
import { MealCamera } from '../../../../components/cupcake/MealCamera';
import { lastLoggedMeal, mealIsCounted } from '../../../../components/cupcake/nutritionModel';
import { CUPCAKE_VERSION } from '../../../../components/cupcake/appVersion';
import type { TodayRecapSnapshot } from '../../../../components/cupcake/noir/WelcomeBack';
import { useStepsHistory } from '../../../../components/cupcake/noir/useStepsHistory';
import { useNowMinute } from '../../../../components/cupcake/useNowMinute';
import { TodayDashboard, type TodaySpend } from '../../../../components/cupcake/noir/TodayDashboard';
import { todayFoodContext } from '../../../../components/cupcake/noir/todayContext';
import { ConnectionsHub } from '../../../../components/cupcake/noir/ConnectionsHub';
import { NotificationsPopover, type NotificationTarget } from '../../../../components/cupcake/noir/NotificationsPopover';
import { FitnessWorkspace } from '../../../../components/cupcake/noir/FitnessWorkspace';
import AiAllowanceBar from '../../../../components/cupcake/AiAllowanceBar';

export const metadata = {
  title: 'CupcakeGPT',
  description: "Matt's AI accountability app — chat, snap your food for calories, and see everything Cupcake is tracking.",
  createdAt: '2026-08-09',
};

const API = 'https://automate.hales.ai/webhook';
const authHeaders = privateAccessHeaders;
async function readJson(response: Response) {
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}
async function updateIntervention(entry: DashboardEntry, note: string, boughtAnyway: boolean | null) {
  const details = entry.details || {};
  const response = await fetch(`${API}/cupcake-intervention-update`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: entry.id,
      note,
      boughtAnyway,
      merchant: details.merchant || String(entry.title || '').replace(/^Intervention:\s*/, ''),
      sheetDate: details.sheetDate || entry.date,
      sheetTime: details.sheetTime || entry.time || '',
    }),
  });
  await readJson(response);
}
const ICON = CUPCAKE_LAUNCH_ICON;
/** Header identity: the full "MyCupcake — Owner" label for everyone; on phones the owner is visually hidden (still read
 *  aloud, and shown in Settings → Account & security) so the name is never cut off. */
function AccountIdentityLabel({ assistantName, owner }: { assistantName: string; owner: string }) {
  return <><span>{personalAssistantName(assistantName)}</span><span className="cc-account-owner"> — {owner}</span></>;
}

async function loadDashboardStats(range: DashboardRange, cursor?: string): Promise<DashboardStats> {
  const data = await feedRequest(range.preset === 'all' ? {scope:'history',...(cursor ? {cursor} : {})} : {start:range.start,end:range.end});
  const entries: DashboardEntry[] = (data.items || []).map((item, index) => ({ id: item.id || `${item.type}-${item.ts || index}`, type: item.type, date: item.date, time: item.time, title: item.title, body: item.body, amount: item.amount ?? null, currency: item.currency ?? null, calories: item.calories ?? null, details: item.details, icon: item.icon }));
  const coverageNote = feedCoverage(data);
  const outcomes = phoneOutcomesAvailable(data.outcomes) ? data.outcomes as DashboardStats['outcomes'] : undefined;
  return { range: { start: range.preset==='all'?(data.coverage?.start||range.start):range.start, end: range.end, timezone: data.coverage?.timezone || 'America/Chicago', coverage: coverageNote, spendSource: data.coverage?.spendSource },
    totals: { calories: typeof data.totals?.calories === 'number' ? data.totals.calories : null, caloriesPartial:data.totals?.caloriesPartial===true, spend: typeof data.totals?.spendUsd === 'number' ? data.totals.spendUsd : null, currency:ACCOUNT_SESSIONS&&data.totals?.spendUsd==null?undefined:'USD', weightLb:data.totals?.weightLb??null,weightDate:data.totals?.weightDate||'' },
    series:(data.daily||[]).map(day=>({date:day.date,calories:day.calories??null,spend:day.spendUsd??null})),
    entries,nextCursor:data.nextCursor,totalCount:data.coverage?.totalCount??undefined,outcomes,
    phoneOutcomesAvailable:ACCOUNT_SESSIONS ? !!outcomes : undefined,localComplete:data.coverage?.localComplete,coverage:coverageNote||undefined };

}

type FeedItem = { id?: string; type: string; icon: string; title: string; body: string; date: string; time: string; ts: number; calories?: number | null; amount?: number | null; currency?: string | null; details?: { mealId?: string | null; [key: string]: unknown } };
type FoodResult = { logError?: string; meal?: FoodMeal; duplicate?: boolean; error?: boolean; Description?: string; description?: string; Calories?: number; calories?: number; Sugar?: number; sugar_g?: number; Protein?: number; protein_g?: number; Carbs?: number; carbs_g?: number };



const tabs = [
  {key:'feed',label:'Today',Icon:Home}, {key:'snap',label:'Food',Icon:Camera},
  {key:'library',label:'Library',Icon:Library}, {key:'chat',label:'Assistant',Icon:MessageCircle},
] as const;
type TabKey = 'feed' | 'talk' | 'record' | 'library' | 'chat' | 'snap' | 'week' | 'fitness' | 'reports' | 'clock' | 'voice-history';
const isAssistantTab = (tab: TabKey) => ['chat','talk','record'].includes(tab);
const assistantModeFor = (tab: TabKey): AssistantMode => tab === 'talk' ? 'voice' : tab === 'record' ? 'record' : 'text';
type InstallPrompt = Event & {prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>};
type AccessGate = 'form' | 'opening' | 'retry' | 'ready';
const TAB_KEYS: readonly TabKey[] = ['feed', 'talk', 'record', 'library', 'chat', 'snap', 'week', 'fitness', 'reports', 'clock', 'voice-history'];

function tabFromSearch(search: string): TabKey {
  const params = new URLSearchParams(search);
  const explicit = params.get('tab');
  if (!ACCOUNT_SESSIONS && (explicit === 'clock' || explicit === 'voice-history')) return 'feed';
  if (explicit && (TAB_KEYS as readonly string[]).includes(explicit)) return explicit as TabKey;
  if (explicit == null) {
    if (params.has('recording') || params.has('document') || params.has('analysis')) return 'library';
    if (params.has('shared')) return 'record';
    if (params.has('thread')) return 'chat';
  }
  return 'feed';
}
function tabHref(next: TabKey) {
  const url = new URL(location.href);
  url.searchParams.set('tab', next);
  return `${url.pathname}${url.search}${url.hash}`;
}
function historyBase(): Record<string, unknown> {
  const current = history.state;
  return current && typeof current === 'object' ? { ...(current as Record<string, unknown>) } : {};
}
function assistantReturnLocation(tab: TabKey, state: { from?: unknown; scroll?: unknown } | null) {
  if (!ACCOUNT_SESSIONS || !isAssistantTab(tab) || !state) return null;
  const page = TAB_KEYS.find(key => key === state.from && !isAssistantTab(key));
  if (!page) return null;
  const scroll = typeof state.scroll === 'number' && Number.isFinite(state.scroll) ? Math.max(0, state.scroll) : 0;
  return { page, scroll };
}
function uncountedFoodState(value: unknown) {
  if (typeof value !== 'string') return false;
  const normalized = value.trim().toLowerCase().replace(/[\s_]+/g, '-');
  return normalized === 'estimate-only' || normalized === 'review-needed' || normalized === 'needs-review';
}
function foodFieldSources(item: FeedItem): Record<string, unknown>[] {
  const sources: Record<string, unknown>[] = [];
  if (item.details && typeof item.details === 'object') sources.push(item.details);
  const top = item as FeedItem & Record<string, unknown>;
  if (['countedInTotals', 'logState', 'status', 'sheetLoggedAt'].some(key => Object.prototype.hasOwnProperty.call(top, key))) sources.push(top);
  return sources;
}
function foodNeedsOk(item: FeedItem) {
  if (item.type !== 'food') return false;
  const sources = foodFieldSources(item);
  if (!sources.length) return false;
  if (sources.some(source => source.countedInTotals === true)) return false;
  if (sources.some(source => source.countedInTotals === false)) return true;
  if (sources.some(source => uncountedFoodState(source.logState) || uncountedFoodState(source.status))) return true;
  const exposed = sources.filter(source => Object.prototype.hasOwnProperty.call(source, 'sheetLoggedAt'));
  if (!exposed.length) return false;
  return !exposed.some(source => typeof source.sheetLoggedAt === 'string' && source.sheetLoggedAt.trim());
}
function mealsNeedingOk(items: FeedItem[]) {
  const seen = new Set<string>();
  let count = 0;
  items.forEach((item, index) => {
    if (!foodNeedsOk(item)) return;
    const mealId = typeof item.details?.mealId === 'string' ? item.details.mealId : '';
    const key = mealId || item.id || String(item.ts || index);
    if (seen.has(key)) return;
    seen.add(key);
    count += 1;
  });
  return count;
}
// Kept for reuse (the Today timeline now formats times with pulseModel.itemClock).
function signalClock(time?: string, date?: string, ts?: number) {
  const format = (ms: number) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ms)).replace(/[\u202f\u00a0]/g, ' ');
  if (time) {
    const direct = Date.parse(time);
    if (Number.isFinite(direct)) return format(direct);
    const match = time.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/);
    if (match) {
      const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      let offset = match[4];
      if (offset !== 'Z' && !offset.includes(':')) {
        const sign = offset[0];
        const digits = offset.slice(1);
        offset = digits.length <= 2 ? `${sign}${digits.padStart(2, '0')}:00` : `${sign}${digits.slice(0, 2)}:${digits.slice(2, 4)}`;
      }
      const parsed = Date.parse(`${day}T${match[1].padStart(2, '0')}:${match[2]}:${(match[3] || '00').padStart(2, '0')}${offset}`);
      if (Number.isFinite(parsed)) return format(parsed);
    }
    if (/\d{1,2}:\d{2}/.test(time)) return time;
  }
  if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) return format(ts < 1e12 ? ts * 1000 : ts);
  return time || '';
}
function weightAge(measuredAt: string) {
  const ms = Date.parse(measuredAt);
  if (!Number.isFinite(ms) || Date.now() - ms <= 48 * 60 * 60 * 1000) return null;
  const day = (value: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
  const days = Math.round((Date.parse(`${day(Date.now())}T12:00:00Z`) - Date.parse(`${day(ms)}T12:00:00Z`)) / 86400000);
  return days <= 1 ? 'yesterday' : `${days} days ago`;
}
function recentMealStatus(meal: FoodMeal) {
  if (meal.status === 'analysis_failed') return 'Retry needed';
  if (meal.needsClarification || uncountedFoodState(meal.logState)) return 'Review needed';
  return 'Estimate only';
}
function photoConsumedAt(createdAt?: string) {
  if (!createdAt) return '';
  const ms = Date.parse(createdAt);
  if (!Number.isFinite(ms) || ms > Date.now()) return '';
  return new Date(ms).toISOString();
}
function foodReviewFirst() {
  try {
    if (typeof sessionStorage === 'undefined' || personalStorage('sessionStorage').getItem('cupcake-food-review') !== '1') return false;
    personalStorage('sessionStorage').removeItem('cupcake-food-review');
    return true;
  } catch { return false; }
}

// Consume the widget fragment before the sign-in screen or any account requests.
let scoreLaunch = ACCOUNT_SESSIONS ? takeWidgetScoreLaunch() : null;

const CupcakeGPT: React.FC<{accountIdentity?:AccountIdentity}> = ({accountIdentity}) => {
  useCupcakeViewport();
  const [shortcut, setShortcut] = useState(() => ACCOUNT_SESSIONS && accountIdentity ? scoreLaunch ?? accountShortcut(new URL(location.href)) : null);
  useEffect(() => { scoreLaunch = null; }, []);
  const dismissShortcut = useCallback(() => setShortcut(null), []);
  const talkPreview = shortcut?.kind === 'talk';
  const [tab, setTabState] = useState<TabKey>(() => shortcut ? 'feed' : tabFromSearch(location.search));
  const [guided, setGuided] = useState<'personal'|'billing'|'coach'|null>(() => {
    if (!ACCOUNT_SESSIONS || !accountIdentity || shortcut) return null;
    const params = new URLSearchParams(location.search);
    return params.get('billing')==='return' ? 'billing' : params.get('setup')==='personal' ? 'personal' : null;
  });
  const [setupOpen, setSetupOpen] = useState(false);
  const [personalOpen, setPersonalOpen] = useState(false);
  const [interviewMode, setInterviewMode] = useState(false);
  const [reviewInterview, setReviewInterview] = useState<VoiceSession>();
  const [setupNotice, setSetupNotice] = useState<string | { coach: string }>('');
  const appearance = useAssistantAppearance();
  const usualName = appearance.name.trim() || (appearance.persona==='matthieu'?'Matthieu':'Cupcake');
  const [talkContextVersion, setTalkContextVersion] = useState(0);
  const [assistantMode, setAssistantMode] = useState<AssistantMode>(() => assistantModeFor(tab));
  const [initialReturn] = useState(() => assistantReturnLocation(tab, history.state));
  const returnTab = useRef<TabKey>(initialReturn?.page ?? 'feed');
  const returnScroll = useRef(initialReturn?.scroll ?? 0);
  const [voiceStartIntent, setVoiceStartIntent] = useState<VoiceStartIntent | null>(null);
  const [quoteState, setQuoteState] = useState<LiveVoiceQuoteState>({state:'checking'});
  const [compactCall, setCompactCall] = useState(talkPreview);
  const [sleepDrill, setSleepDrill] = useState<string | null>(null);
  const [compactHost, setCompactHost] = useState<HTMLDivElement | null>(null);
  const [receiptHost, setReceiptHost] = useState<HTMLDivElement | null>(null);
  const [panelReceiptHost, setPanelReceiptHost] = useState<HTMLDivElement | null>(null);
  const callTrigger = useRef<HTMLButtonElement | null>(null);
  const callPosition = useRef<{url:string; top:number} | null>(null);
  const restoreCallPosition = useRef(false);
  const restoreCallFocus = useRef(false);
  const callHeading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (compactCall) {
      callHeading.current?.focus({preventScroll:true});
    } else if (restoreCallPosition.current) {
      restoreCallPosition.current = false;
      const origin = callPosition.current;
      if (origin?.url === location.href) window.scrollTo({top:origin.top, behavior:'instant'});
    }
  }, [compactCall]);
  const historyView = tab === 'voice-history';
  const displayMode = historyView ? 'voice' : assistantMode;
  const assistantOpen = isAssistantTab(tab);
  const focusCallOrigin = useCallback(() => {
    const source = callTrigger.current;
    const trigger = source?.isConnected && !source.disabled && source.getClientRects().length ? source :
      document.querySelector<HTMLButtonElement>('.cc-account-nav [data-nav="talk"]');
    if (!trigger?.isConnected || trigger.disabled || !trigger.getClientRects().length) return false;
    trigger.focus({preventScroll:true});
    return document.activeElement === trigger;
  }, []);
  const closeCompact = useCallback(() => {
    restoreCallPosition.current = true;
    const focus = document.activeElement;
    restoreCallFocus.current = focus === document.body || !!focus?.closest('#cupcake-live-call');
    setCompactCall(false); setVoiceStartIntent(null); setShortcut(null);
  }, []);
  useBackClose(compactCall, closeCompact);
  const screen = assistantOpen ? returnTab.current : tab;
  const navigationScreen = screen === 'week' || screen === 'reports' ? 'feed' : screen;
  const [activity, setActivity] = useState({kind: null as 'voice'|'record'|'library'|null, label: '', voiceState: 'idle' as 'idle'|'connecting'|'live'|'ending'});
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const pendingScroll = useRef<number | null>(null);
  const [quickAction, setQuickAction] = useState<'tip' | 'reset' | null>(null);
  const [weekInitialView, setWeekInitialView] = useState<'weight' | null>(null);
  const [settingsOpenReq, setSettingsOpenReq] = useState(0);
  const [settingsCloseReq, setSettingsCloseReq] = useState(0);
  const [connectionsOpenReq, setConnectionsOpenReq] = useState(0);
  const [appearanceOpenReq, setAppearanceOpenReq] = useState(0);
  const [accountOpenReq, setAccountOpenReq] = useState(0);
  const [deviceChoice, setDeviceChoice] = useState(() => ACCOUNT_SESSIONS && accountIdentity ? readDeviceChoice() : null);
  const [sharingOpenReq, setSharingOpenReq] = useState(0);
  const [sharingCloseReq, setSharingCloseReq] = useState(0);
  const [sharingMounted, setSharingMounted] = useState(() => ACCOUNT_SESSIONS && tabFromSearch(location.search) === 'reports');
  const [recap, setRecap] = useState<TodayRecapSnapshot | null>(null);
  const [weighRequest, setWeighRequest] = useState(0);
  const launchCamera = useAccountCamera();
  const clearWeighRequest = useCallback(() => setWeighRequest(0), []);
  const [missedCallsCount, setMissedCallsCount] = useState(0);
  const [speak, setSpeak] = useState(false);
  const [access, setAccess] = useState<AccessGate>(() => (accountIdentity ? 'ready' : readPrivateAccess() ? 'opening' : 'form'));
  const [accentHeat, setAccentHeat] = useAccentHeat();
  const [schemeChoice, setSchemeChoice] = useAccountScheme();
  const [keyInput, setKeyInput] = useState(readPrivateAccess);
  const [unlocking, setUnlocking] = useState(false);
  const [accessError, setAccessError] = useState('');
  const [persistenceNotice, setPersistenceNotice] = useState('');
  const accessAttempt = useRef(0);
  const cancelAccessAttempt = useCallback(() => { ++accessAttempt.current; }, []);
  const [mediaBusy, setMediaBusy] = useState(false);
  const callBusy = activity.voiceState !== 'idle';
  const [turnBusy, setTurnBusy] = useState(false);
  const intake = useAccountIntake(ACCOUNT_SESSIONS && !!accountIdentity,
    !!guided || setupOpen || interviewMode || mediaBusy || callBusy || compactCall || turnBusy);
  // One verified intake drives both the app and conversation. The underlying
  // assistant remains available if the user clears their coach.
  const coach = ACCOUNT_SESSIONS && accountIdentity ? selectedCoach(intake.profile) : undefined;
  // Until the first read, continue the public launcher artwork rather than
  // flashing a different stored assistant. Never route a conversation by URL.
  const headerCoach = intake.initialLoad ? launchGuide(location.search) : coach;
  const assistantName = coach?.[1] || usualName;
  const displayPersona = coach ? (coach[0] === 'knox' ? 'matthieu' : 'cupcake') : appearance.persona;
  const showPortrait = usePortrait(!!coach);
  useAssistantDocumentBrand(assistantName, displayPersona, true, !!accountIdentity && showPortrait,
    coach && coachImage(coach, showPortrait));
  useFeedbackSession(!ACCOUNT_SESSIONS || access !== 'ready' || callBusy || mediaBusy || compactCall);
  useEffect(() => {
    if (!ACCOUNT_SESSIONS || access !== 'ready' || !accountIdentity) return;
    // A retried confirmation can be reported from multiple surfaces.
    const confirmed = new Set<string>();
    const saved = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (!id || confirmed.has(id)) return;
      confirmed.add(id);
      cue('saved');
    };
    window.addEventListener(MEAL_LOGGED_EVENT, saved);
    return () => window.removeEventListener(MEAL_LOGGED_EVENT, saved);
  }, [access, accountIdentity]);
  const logDisabled = mediaBusy || callBusy || compactCall;
  const coachPicker: CoachPicker | undefined = ACCOUNT_SESSIONS && accountIdentity && intake.profile ? {
    guide: coach,
    busy: logDisabled || turnBusy || interviewMode,
    open: () => {
      setSettingsCloseReq(n => n + 1);
      setGuided(intake.profile?.status === 'complete' ? 'coach' : 'personal');
    },
  } : undefined;
  const talkDisabled = !callBusy && (mediaBusy || quoteState.state === 'checking');
  useLayoutEffect(() => {
    if (compactCall || !restoreCallFocus.current) return;
    const focus = document.activeElement;
    if (focus && focus !== document.body && !focus.closest('#cupcake-live-call')) {
      restoreCallFocus.current = false;
    } else if (quoteState.state !== 'checking' && !talkDisabled && focusCallOrigin()) restoreCallFocus.current = false;
  }, [compactCall, quoteState.state, talkDisabled, focusCallOrigin]);
  const voiceNotice = quoteState.state === 'ready'
    ? `Voice · ${'$' + (Math.ceil(quoteState.quote.reservedMicros / 10_000) / 100).toFixed(2)} max hold · ${quoteState.quote.allowanceLimited ? '' : `${quoteState.quote.maxSeconds}s${quoteState.quote.audioFits?' fits':''} · `}mic & saved context to Vapi`
    : quoteState.state === 'checking' ? 'Checking voice availability…' : 'Voice unavailable · Tap Talk for details or type in Chat';
  const typeInstead = () => { dismissShortcut(); setTab('chat'); };
  const [install, setInstall] = useState<InstallPrompt | null>(null);
  useBackClose(!!quickAction, () => setQuickAction(null));
  useScreenAwake(mediaBusy);
  const openSettings = useCallback((section?: 'sharing' | 'connections' | 'account' | 'appearance') => {
    setSettingsOpenReq(n => n + 1);
    if (section === 'appearance') setAppearanceOpenReq(n => n + 1);
    if (section === 'account') setAccountOpenReq(n => n + 1);
    if (section === 'connections') setConnectionsOpenReq(n => n + 1);
    if (section === 'sharing') {
      setSharingMounted(true);
      setSharingOpenReq(n => n + 1);
    }
  }, []);
  const chooseDevice = (choice: DeviceChoice) => {
    if (!ACCOUNT_SESSIONS || !accountIdentity) return;
    setDeviceChoice(choice);
    if (!saveDeviceChoice(choice)) setPersistenceNotice('This browser couldn’t save your phone setup choice. It applies until this page closes.');
  };
  const setTab = useCallback((next: TabKey) => {
    restoreCallFocus.current = false;
    setVoiceStartIntent(null);
    setCompactCall(false);
    if (next !== 'feed') setWeighRequest(0);
    setSleepDrill(null);
    setSetupNotice('');
    if (next !== 'talk') setInterviewMode(false);
    if (ACCOUNT_SESSIONS && next === 'reports') {
      openSettings('sharing');
      if (tabRef.current !== 'reports') {
        history.replaceState({ ...historyBase(), scroll: window.scrollY }, '');
        history.pushState({ scroll: 0 }, '', tabHref('reports'));
        tabRef.current = 'reports';
        setTabState('reports');
      }
      return;
    }
    if (next !== 'week') setWeekInitialView(null);
    if (isAssistantTab(next)) setAssistantMode(assistantModeFor(next));
    if (tabRef.current==='reports' && isAssistantTab(next)) returnTab.current='feed';
    else if (!isAssistantTab(tabRef.current)) returnTab.current = tabRef.current;
    if (tabRef.current === next) return;
    history.replaceState({ ...historyBase(), scroll: window.scrollY }, '');
    let scroll = 0;
    const openingAssistant = ACCOUNT_SESSIONS && isAssistantTab(next);
    if (openingAssistant) {
      if (!isAssistantTab(tabRef.current)) returnScroll.current = window.scrollY;
      scroll = returnScroll.current;
    } else if (ACCOUNT_SESSIONS && isAssistantTab(tabRef.current) && next === returnTab.current) {
      scroll = returnScroll.current;
    }
    history.pushState(openingAssistant ? { scroll, from: returnTab.current } : { scroll }, '', tabHref(next));
    tabRef.current = next;
    pendingScroll.current = scroll;
    setTabState(next);
  }, [openSettings]);
  const goHome = useCallback(() => {
    setQuickAction(null);
    setSetupOpen(false);
    setSettingsCloseReq(n => n + 1);
    setTab('feed');
    pendingScroll.current = 0;
    window.scrollTo({top:0, behavior:'instant'});
  }, [setTab]);
  const requestWeighIn = () => {
    goHome();
    setWeighRequest(n => n + 1);
  };
  const [talkResult, setTalkResult] = useState<{sessionId: string; generation: number}>();
  const handleNotificationNavigate = useCallback((target: NotificationTarget, talkSessionId?: string) => {
    if (target === 'voice-history' && talkSessionId) {
      setTalkResult({sessionId: talkSessionId, generation: sessionSnapshot().generation});
    }
    if (target === 'settings') { openSettings(); return; }
    if (target === 'receipts') {
      openLibraryReceipts();
      return;
    }
    setTab(target);
  }, [openSettings, setTab]);
  const openWeightHistory = useCallback(() => { setWeekInitialView('weight'); setTab('week'); }, [setTab]);
  function openAssistantMode(mode: AssistantMode, event?: React.MouseEvent<HTMLButtonElement>) {
    if (ACCOUNT_SESSIONS && mode === 'voice' && event) openTalkFromTap(event);
    else setTab(mode === 'voice' ? 'talk' : mode === 'record' ? 'record' : 'chat');
  }
  function openTalkFromTap(event: React.MouseEvent<HTMLButtonElement>) {
    if (!ACCOUNT_SESSIONS || !accountIdentity) { setTab('talk'); return; }
    if (talkDisabled || !event.nativeEvent.isTrusted) return;
    event.currentTarget.focus({preventScroll:true});
    callTrigger.current = event.currentTarget.closest('.nx-notif-panel')
      ? document.querySelector<HTMLButtonElement>('.nx-notif-btn') : event.currentTarget;
    callPosition.current = {url:location.href, top:window.scrollY};
    restoreCallPosition.current = false;
    restoreCallFocus.current = false;
    setCompactCall(true);
    if (callBusy || mediaBusy || quoteState.state !== 'ready') return;
    setInterviewMode(false);
    const intent = createVoiceStartIntent(event.nativeEvent, quoteState.quote);
    if (intent) setVoiceStartIntent(intent);
  }
  const openTalkAbout = (entry: DashboardEntry) => { personalStorage('sessionStorage').setItem(TALK_SEED_KEY, JSON.stringify(talkSeedFromIntervention(entry))); setTalkContextVersion(version=>version+1); setTab('talk'); };
  const connect = useCallback(async (key: string, restoring = false) => {
    const attempt = ++accessAttempt.current;
    setUnlocking(true); setAccessError('');
    if (restoring) setAccess('opening');
    try {
      const r = await fetch(`${API}/cupcake-feed`, { headers: { 'X-Cupcake-Key': key }, signal: AbortSignal.timeout(20000), cache: 'no-store' });
      if (attempt !== accessAttempt.current) return;
      if (r.status === 401 || r.status === 403) {
        clearPrivateAccess(); setKeyInput(''); setAccess('form');
        setAccessError(restoring ? 'Your saved sign-in is no longer valid. Enter your Cupcake password.' : 'Check your Cupcake password, then try again.');
        return;
      }
      if (!r.ok) throw Error();
      setPersistenceNotice(savePrivateAccess(key) ? '' : 'This browser could not save your sign-in. Cupcake is open for this session.');
      setAccess('ready');
    } catch {
      if (attempt !== accessAttempt.current) return;
      if (restoring) {
        setAccess('retry');
        setAccessError("Couldn't connect. Your saved sign-in is still on this device. Try again.");
      } else setAccessError('Check your Cupcake password and connection, then try again.');
    } finally { if (attempt === accessAttempt.current) setUnlocking(false); }
  }, []);
  const unlock = (e: React.FormEvent) => { e.preventDefault(); if (keyInput.trim() && !unlocking) void connect(keyInput.trim()); };
  const finishLock = useCallback(() => {
    if (ACCOUNT_SESSIONS) { void accountControl('sign-out',{}).catch(()=>{}); return; }
    cancelAccessAttempt();
    const cleared = clearPrivateAccess();
    setKeyInput(''); setAccess('form'); setUnlocking(false); setPersistenceNotice('');
    setAccessError(cleared ? '' : 'This browser could not remove your saved sign-in. Clear this site’s browser data to finish locking it.');
  }, [cancelAccessAttempt]);
  const lock = useCallback(async () => {
    if (!await appConfirm(ACCOUNT_SESSIONS?`Sign out of ${assistantName} on this browser and stop active media?`:`Lock ${assistantName} on this browser?`,{title:'Sign out?',yes:'Sign out',danger:true})) return;
    finishLock();
  }, [finishLock, assistantName]);
  useEffect(() => {
    if (ACCOUNT_SESSIONS) return;
    const saved = readPrivateAccess(); if (saved) void connect(saved, true);
    const storageChanged = (event: StorageEvent) => { if (event.storageArea === localStorage && (event.key === PRIVATE_ACCESS_STORAGE || event.key === null) && event.newValue === null) finishLock(); };
    window.addEventListener('storage', storageChanged);
    return () => { cancelAccessAttempt(); window.removeEventListener('storage', storageChanged); };
  }, [connect, finishLock, cancelAccessAttempt]);
  useLayoutEffect(() => {
    if (pendingScroll.current == null) return;
    const y = pendingScroll.current;
    pendingScroll.current = null;
    window.scrollTo(0, y);
  });
  useEffect(() => {
    const url = new URL(location.href);
    url.searchParams.set('tab', tabRef.current);
    // A home-screen shortcut may ask for the camera; the marker is used once and never stays in the address.
    if (ACCOUNT_SESSIONS && url.searchParams.get('shortcut') === 'camera' && tabRef.current === 'snap') requestFoodCamera();
    if (ACCOUNT_SESSIONS && tabRef.current === 'reports') openSettings('sharing');
    if (url.searchParams.get('shortcut')==='note' || url.hash.startsWith('#cq1.')) url.hash='';
    url.searchParams.delete('shortcut');
    url.searchParams.delete('billing');
    url.searchParams.delete('setup');
    const previousRestoration = 'scrollRestoration' in history ? history.scrollRestoration : undefined;
    if (previousRestoration) history.scrollRestoration = 'manual';
    history.replaceState({ ...historyBase(), scroll: initialReturn?.scroll ?? window.scrollY }, '', `${url.pathname}${url.search}${url.hash}`);
    const onPop = (event: PopStateEvent) => {
      const path = location.pathname.replace(/\/+$/, '') || '/';
      if (path !== CUPCAKE_ENTRY) return;
      setShortcut(null);
      const next = tabFromSearch(location.search);
      restoreCallFocus.current = false;
      setVoiceStartIntent(null);
      setCompactCall(false);
      if (next !== 'talk') setInterviewMode(false);
      tabRef.current = next;
      const state = event.state as { scroll?: unknown; from?: TabKey } | null;
      pendingScroll.current = state && typeof state.scroll === 'number' ? state.scroll : 0;
      if (isAssistantTab(next)) {
        setAssistantMode(assistantModeFor(next));
        const origin = assistantReturnLocation(next, state);
        returnTab.current = origin?.page ?? returnTab.current;
        returnScroll.current = origin?.scroll ?? 0;
      } else returnTab.current = next;
      if (ACCOUNT_SESSIONS && next === 'reports') openSettings('sharing');
      setTabState(next);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (previousRestoration) history.scrollRestoration = previousRestoration;
    };
  }, [openSettings, initialReturn]);
  useEffect(()=>{
    if (!ACCOUNT_SESSIONS) return; // The account app only listens for the browser's install offer; its manifest comes from useAccountInstallMetadata.
    const before=(e:Event)=>{e.preventDefault();setInstall(e as InstallPrompt);},done=()=>setInstall(null);
    window.addEventListener('beforeinstallprompt',before);window.addEventListener('appinstalled',done);
    return()=>{window.removeEventListener('beforeinstallprompt',before);window.removeEventListener('appinstalled',done);};
  },[]);
  useEffect(()=>{
    if (ACCOUNT_SESSIONS) return; // Account launch metadata is separate; legacy sharing stays scoped here.
    const links:HTMLLinkElement[]=[];
    for(const [rel,href] of [['manifest','/cupcake.webmanifest'],['apple-touch-icon',CUPCAKE_ACCOUNT_INSTALL_ICON]]){const l=document.createElement('link');l.rel=rel;l.href=href;document.head.appendChild(l);links.push(l);}
    if('serviceWorker'in navigator)void navigator.serviceWorker.register('/cupcake-sw.js',{scope:'/cupcake'}).then(()=>navigator.serviceWorker.ready).then(registration=>registration.active?.postMessage({type:'cupcake-browser-mode',accountSessions:ACCOUNT_SESSIONS})).catch(()=>{});
    const before=(e:Event)=>{e.preventDefault();setInstall(e as InstallPrompt);};window.addEventListener('beforeinstallprompt',before);
    return()=>{links.forEach(l=>l.remove());window.removeEventListener('beforeinstallprompt',before);};
  },[]);
  const promptInstall = () => { if (!install) return; void install.prompt().then(() => install.userChoice).then(() => setInstall(null)); };
  const retrySavedSignIn = () => { const saved = readPrivateAccess(); if (saved) void connect(saved, true); else setAccess('form'); };
  if (access === 'form') return <main className="cc-app" data-appearance={appearance.appearance}><form className="cc-unlock" onSubmit={unlock}><img src={ICON} alt="Cupcake"/><span className="cc-eyebrow">JUST BETWEEN US</span><h1>Your day.<br/>Your conversations.<br/><span style={{color:'var(--cc-pink)'}}>Your Cupcake.</span></h1><p>Talk, record, and keep track of what matters. Your private space works on your phone and computer.</p><label className="cc-label">Cupcake password<input type="password" autoComplete="current-password" required disabled={unlocking} value={keyInput} onChange={e=>setKeyInput(e.target.value)}/></label><button className="cc-primary" disabled={unlocking}><LockKeyhole size={18}/>{unlocking?'Connecting…':'Open Cupcake'}</button>{accessError&&<p role="alert">{accessError}</p>}<p style={{fontSize:13}}>Cupcake keeps you signed in on this browser. Use Lock to remove the saved sign-in on a shared device. Private recordings and feed data are never included in the public website.</p><a className="cc-text-button" href="/">← Hales.ai</a></form></main>;
  return <div className="cc-app" data-appearance={appearance.appearance} data-entry={ACCOUNT_SESSIONS?'account':undefined}
    onClick={event => {
      // Only a real activation gets a tactile tick. Dedicated controls own their own feedback.
      if (!ACCOUNT_SESSIONS || !event.isTrusted || !(event.target instanceof Element)) return;
      const button = event.target.closest('button:enabled, summary, input[type="checkbox"]:enabled');
      if (button && !button.closest('.cc-feedback-settings, .cc-nav, .cc-cam-shutter, .nx-md-face, .nx-md-key, .nx-notif-btn, [aria-disabled="true"]')) cue('tap');
    }}><header className="cc-top">{ACCOUNT_SESSIONS && accountIdentity ? (
      <button type="button" className="cc-header-home" aria-label="Go to Today" aria-describedby="cupcake-home-identity" onClick={goHome}>
        <AssistantPortrait guide={headerCoach} persona={displayPersona} name={headerCoach?.[1] || assistantName} small/>
        <span className="cc-header-home-copy"><strong id="cupcake-home-identity" className="cc-account-identity"><AccountIdentityLabel assistantName={headerCoach?.[1] || assistantName} owner={accountIdentity.name || accountIdentity.email}/></strong><small><Home size={13} aria-hidden="true"/>Today</small></span>
      </button>
    ) : <><AssistantPortrait guide={coach} persona={displayPersona} name={assistantName} small/><div><strong className="cc-account-identity">{accountIdentity?<AccountIdentityLabel assistantName={assistantName} owner={accountIdentity.name||accountIdentity.email}/>:assistantName}</strong><small>Your private companion</small>{!ACCOUNT_SESSIONS&&<span className="cc-version" title="App version">Original · v{CUPCAKE_VERSION}</span>}</div></>}
      {ACCOUNT_SESSIONS && accountIdentity && access === 'ready' && <QuickNoteButton disabled={logDisabled}/>}
      {ACCOUNT_SESSIONS&&access==='ready'&&<NotificationsPopover ownerName={(accountIdentity?.name || accountIdentity?.email || 'there').split(/[\s@]/)[0]} previewSurface={!quickAction && !compactCall && !setupOpen && !callBusy && (tab==='feed' || tab==='snap') ? tab : undefined} recap={{assistantName, snapshot:recap, onCamera:button=>{if(launchCamera)launchCamera(button);else setTab('snap');}, onTalk:openTalkFromTap, talkDisabled, onWeigh:requestWeighIn, onOpenToday:goHome}} onNavigate={handleNotificationNavigate} onSummary={s=>setMissedCallsCount(s.missedCalls7d)}/>}{ACCOUNT_SESSIONS && accountIdentity && <AccountMenu logDisabled={logDisabled} onChat={() => openAssistantMode('text')} onHistory={() => setTab('voice-history')} onSettings={() => openSettings()} onCharacter={() => openSettings('appearance')}/>}<CupcakeSettings menuTriggerId={ACCOUNT_SESSIONS && accountIdentity ? 'cupcake-menu-button' : undefined} openRequest={settingsOpenReq} closeRequest={settingsCloseReq} onOpenChange={isOpen=>{if(!isOpen){setSharingMounted(false);setSharingCloseReq(n=>n+1);}}} onSignOut={()=>void lock()} signOutLabel={accountIdentity?'Sign out':'Lock'} signOutAriaLabel={accountIdentity?`Sign out of ${assistantName}`:`Lock ${assistantName}`} signOutDisabled={mediaBusy&&!accountIdentity}>
      {accountIdentity && (intake.profile || intake.loadError) && <SettingsGroup title="Personal setup"
        closeRequest={sharingCloseReq} onToggle={setPersonalOpen}>
        {intake.profile && <button className="cc-secondary" disabled={mediaBusy} onClick={()=>{setGuided('personal'); setSettingsCloseReq(n=>n+1);}}>Guided setup</button>}
        <button className="cc-secondary" disabled={mediaBusy} onClick={()=>{setGuided('billing'); setSettingsCloseReq(n=>n+1);}}>Account access</button>
        {intake.profile ? <button className="cc-secondary" onClick={() => {setReviewInterview(undefined); setSetupOpen(true); setSettingsCloseReq(n => n + 1);}}>{intake.profile.status === 'complete' ? 'Review my preferences' : intake.profile.status === 'draft' ? 'Continue setup' : 'Personalize Cupcake'}</button> :
          <button className="cc-secondary" onClick={intake.reload}>Retry loading preferences</button>}
        {ACCOUNT_SESSIONS && personalOpen && !logDisabled && !turnBusy && intake.profile?.status==='complete' &&
          <MeetCupcake generation={sessionSnapshot().generation} profile={intake.profile} onSaved={intake.setProfile}/>}
      </SettingsGroup>}
      {ACCOUNT_SESSIONS&&accountIdentity&&<PhoneContactSettings generation={sessionSnapshot().generation} closeRequest={sharingCloseReq}/>}
      <SettingsGroup title="Appearance" id="settings-appearance" openRequest={appearanceOpenReq} closeRequest={sharingCloseReq}>
        <AssistantAppearanceSettings {...appearance} coach={coachPicker}/>{ACCOUNT_SESSIONS&&<AccountSchemeSettings choice={schemeChoice} onChange={setSchemeChoice}/>}{!ACCOUNT_SESSIONS&&<AccentHeatToggle heat={accentHeat} onChange={setAccentHeat}/>}</SettingsGroup>
      {ACCOUNT_SESSIONS&&accountIdentity&&<SettingsGroup id="settings-sharing" title="Sharing & Reports" openRequest={sharingOpenReq} closeRequest={sharingCloseReq} onToggle={open=>setSharingMounted(open)}>{sharingMounted&&<SectionBoundary label="Authorized reports"><AccountCoachView identity={accountIdentity} assistantName={assistantName} onPersonal={()=>{setTab('feed');setSharingMounted(false);setSharingCloseReq(n=>n+1);setSettingsCloseReq(n=>n+1);}}/></SectionBoundary>}</SettingsGroup>}
      {accountIdentity&&<><SettingsGroup title="Account & security" openRequest={accountOpenReq}>{ACCOUNT_SESSIONS&&<AiAllowanceBar/>}<AccountControls identity={accountIdentity} assistantName={assistantName} includePrivacy={false}/></SettingsGroup><SettingsGroup title="Download my data"><AccountSelfExport/></SettingsGroup><SettingsGroup title="Close account access" danger><AccountClosureControls identity={accountIdentity}/></SettingsGroup></>}
      <SettingsGroup title="App & updates">{ACCOUNT_SESSIONS&&<p className="cc-muted cc-small cc-app-version">Version v{CUPCAKE_VERSION}</p>}<AppUpdateNotice busy={mediaBusy} part="check"/>{install&&<button type="button" className="cc-text-button" onClick={promptInstall}>Install Cupcake web shortcut ↗</button>}{!ACCOUNT_SESSIONS&&<p className="cc-muted cc-small">To keep Cupcake handy: browser menu → Install app / Add to Home screen.</p>}</SettingsGroup>
      {ACCOUNT_SESSIONS&&<SettingsGroup title="Connections" openRequest={connectionsOpenReq}><ConnectionsHub choice={deviceChoice||'auto'} onChoice={chooseDevice} openRequest={connectionsOpenReq} appleHealth={<AccountAppleHealth/>} iphoneInstall={<AccountInstallInstructions/>} canInstall={!!install} onInstall={promptInstall}/></SettingsGroup>}
      {ACCOUNT_SESSIONS&&accountIdentity&&<SettingsGroup title="Labs"><AccountLabsSettings/></SettingsGroup>}
      {ACCOUNT_SESSIONS&&<details className="cc-settings-extra"><summary>Saved thinking</summary><div><SavedThinkingSection/></div></details>}
    </CupcakeSettings></header>
    <main className="cc-shell">
      {ACCOUNT_SESSIONS&&<ConnectionNotice sassy={displayPersona!=="matthieu"}/>}<AppUpdateNotice busy={mediaBusy} part="banner" />{accountIdentity&&<details className="cc-account-note"><summary>Your private account · Sharing details</summary><p>You’re in your private account. Manage coach reports and meal-photo sharing in Settings. <button type="button" className="cc-text-button" onClick={()=>openSettings('sharing')}>Open Sharing &amp; Reports</button></p></details>}
      {persistenceNotice&&<p role="status" className="cc-muted">{persistenceNotice}</p>}
      {access==='opening'&&<p className="cc-card" role="status">Opening Cupcake…</p>}
      {access==='retry'&&<div className="cc-card" role="alert"><p>Couldn't connect. Your saved sign-in is still on this device. Try again.</p><button type="button" className="cc-secondary" onClick={retrySavedSignIn}>Try again</button></div>}
      {typeof setupNotice === 'string' ? setupNotice && <p role="status" className="cc-muted">{setupNotice}</p>
        : coach && setupNotice.coach === coach[0] && <p role="status" className="cc-muted">
          Saved {coach[1]} for Chat and Talk. Assigned voice · {coachDisplay[coach[0]].voice}.
          {detectPlatform() === 'android' && <button type="button" className="cc-text-button" onClick={()=>openSettings('appearance')}>Android icon &amp; widget</button>}
        </p>}
      {guided && accountIdentity && (intake.profile || guided==='billing') &&
        <GuidedSetup profile={intake.profile || undefined} generation={sessionSnapshot().generation}
          coachOnly={guided==='coach'} membership={guided==='billing'} onDone={(action,saved)=>{
            setGuided(null);
            if (saved) {
              intake.setProfile(saved);
              const savedCoach = guided === 'coach' && selectedCoach(saved);
              setSetupNotice(savedCoach ? { coach: savedCoach[0] } : saved.status==='draft'?'Your setup draft is saved.':'Your preferences are saved.');
            } else if (guided!=='billing') intake.reload();
            if (action) setTab(targetTab[action]);
          }}/>}
      {setupOpen && intake.profile && <AccountIntake profile={intake.profile} interview={reviewInterview} busy={mediaBusy}
        onInterview={() => {setSetupOpen(false); setInterviewMode(true); setTab('talk');}}
        onClose={() => setSetupOpen(false)} onSaved={profile => {intake.setProfile(profile); setSetupOpen(false); setSetupNotice(profile.status === 'complete' ? 'Your preferences are saved.' : 'Your setup draft is saved.');}}/>}
      {access==='ready'&&(screen==='feed'||(ACCOUNT_SESSIONS&&screen==='reports'))&&quickAction&&<QuickReset key={quickAction} mode={quickAction} onBack={()=>setQuickAction(null)} onMode={setQuickAction}/>}
      {access==='ready'&&(screen==='feed'||(ACCOUNT_SESSIONS&&screen==='reports'))&&!quickAction&&<SectionBoundary label="Today"><TodayHome
        onAndroidSteps={accountIdentity && detectPlatform()==='android' && deviceChoice!=='ios' ? ()=>openSettings('connections') : undefined}
        scoreShortcut={shortcut?.kind==='score' && tab==='feed' && !setupOpen && !compactCall
          ? {device:shortcut.device, dismiss:dismissShortcut} : undefined}
        onOpenSleep={day=>{setTab('fitness');setSleepDrill(day);}} coachingStyle={intake.profile?.status === 'complete' ? todayTone(intake.profile.answers) : null} onRecapSnapshot={setRecap} weighRequest={weighRequest} onWeighRequestHandled={clearWeighRequest}
        accountName={accountIdentity?.name||accountIdentity?.email} assistantName={assistantName} persona={displayPersona} coachPicker={coachPicker} missedCallsCount={missedCallsCount} setTab={setTab} onTalk={openTalkFromTap} talkDisabled={talkDisabled} onOpenWeight={ACCOUNT_SESSIONS?openWeightHistory:undefined} setQuickAction={setQuickAction} openTalkAbout={openTalkAbout}/></SectionBoundary>}
      {access==='ready' && ACCOUNT_SESSIONS && screen==='clock' && <SectionBoundary label="Clock"><AccountTimeWorkspace onOpenFood={()=>setTab('snap')} onOpenSleep={day=>{setTab('fitness');setSleepDrill(day);}}/></SectionBoundary>}
      {access==='ready'&&screen==='fitness'&&<SectionBoundary label="Fitness"><FitnessWorkspace sleepDate={sleepDrill} onOpenWeight={openWeightHistory} onOpenSettings={openSettings}/></SectionBoundary>}
      {access==='ready'&&!ACCOUNT_SESSIONS&&screen==='reports'&&accountIdentity&&<SectionBoundary label="Authorized reports"><AccountCoachView identity={accountIdentity} assistantName={assistantName} onPersonal={()=>setTab('feed')}/></SectionBoundary>}
      {access==='ready'&&<AssistantShell onReceiptHost={setPanelReceiptHost} compactCallOpen={compactCall} turnBusy={turnBusy} onHome={ACCOUNT_SESSIONS ? goHome : undefined} historyView={historyView} open={assistantOpen} library={tab==='library'||historyView} mode={displayMode} onMode={openAssistantMode} talkDisabled={talkDisabled} onOpen={()=>{if(callBusy)setCompactCall(true);else openAssistantMode(activity.kind==='voice'?'voice':activity.kind==='record'?'record':assistantMode);}} onMinimize={()=>setTab(returnTab.current)} onLibrary={()=>setTab('library')} busy={mediaBusy} activity={activity} persona={interviewMode ? 'cupcake' : displayPersona} name={interviewMode ? 'Cupcake' : assistantName}
        coach={interviewMode ? undefined : coach}
        onCoach={ACCOUNT_SESSIONS && accountIdentity && intake.profile && displayMode!=='record' && !interviewMode
          ? ()=>setGuided(intake.profile?.status==='complete' ? 'coach' : 'personal') : undefined}>
        <div hidden={!(tab==='library'||displayMode!=='text')}><CupcakeStudio compact={compactCall} compactHost={compactHost} compactReceiptHost={{result:talkResult, consumeResult:()=>setTalkResult(undefined), element:panelReceiptHost ?? receiptHost, openHistory:()=>setTab('voice-history'), restoreFocus:()=>{restoreCallFocus.current = !focusCallOrigin();}}} historyOnly={historyView && !compactCall} onQuoteChange={setQuoteState} onCallEnded={closeCompact} onTypeInstead={typeInstead} startIntent={voiceStartIntent} setupRevision={intake.profile?.revision} hasCompleteSetup={intake.profile?.status === 'complete'} intakeInterview={interviewMode}
          onExitInterview={() => {setTab('feed'); setReviewInterview(undefined); setSetupOpen(true);}}
          onReviewIntake={intake.profile ? session => {setTab('feed'); setReviewInterview(session); setSetupOpen(true);} : undefined}
          assistantName={interviewMode?'Cupcake':assistantName} active={compactCall||historyView||tab==='library'||(assistantOpen&&displayMode!=='text')} keepMediaOnHide showAllowance contextVersion={talkContextVersion} mode={historyView?'talk':tab==='library'?'library':displayMode==='voice'?'talk':'record'} onBusy={setMediaBusy} onActivity={setActivity}/></div>
        <div hidden={tab==='library'||displayMode!=='text'}>{!ACCOUNT_SESSIONS&&<div className="cc-assistant-text-intro"><p className="cc-muted">Your everyday conversations, saved across devices. Library keeps deeper research and original recordings.</p><button className="cc-text-button" onClick={()=>setSpeak(!speak)}>{speak?<Volume2 size={18}/>:<VolumeX size={18}/>}Read replies aloud: {speak?'on':'off'}</button></div>}<SectionBoundary label="Chat"><ChatView active={assistantOpen&&assistantMode==='text'} speak={speak&&!mediaBusy} mediaBusy={mediaBusy||!!guided} locked={mediaBusy} assistantName={assistantName} coachIntro={coach ? coachOpening(coach,intake.profile?.answers.guided) : undefined} onTurnBusy={ACCOUNT_SESSIONS?setTurnBusy:undefined} onMode={ACCOUNT_SESSIONS?openAssistantMode:undefined} talkDisabled={talkDisabled} speakEnabled={ACCOUNT_SESSIONS?speak:undefined} onSpeakChange={ACCOUNT_SESSIONS?setSpeak:undefined}/></SectionBoundary></div>
      </AssistantShell>}
      {access==='ready'&&screen==='snap'&&<SectionBoundary label="Food"><SnapView onBack={()=>setTab('feed')} followupActive={tab==='snap' && !compactCall && !setupOpen}/></SectionBoundary>}{access==='ready'&&screen==='week'&&<><button className="cc-text-button cc-week-back" onClick={()=>setTab('feed')}><ArrowLeft size={17}/>Back to Today</button><SectionBoundary label="Wins & losses"><WeekView initialView={ACCOUNT_SESSIONS?weekInitialView:null} onTalkAbout={openTalkAbout}/></SectionBoundary></>}
    </main>
    {ACCOUNT_SESSIONS && accountIdentity && access === 'ready' && <QuickLogCapture disabled={logDisabled}/>}
    {shortcut?.kind==='note' && !setupOpen && !logDisabled && tab==='feed' &&
      <NoteShortcut fragment={shortcut.fragment} dismiss={dismissShortcut}/>}
    {ACCOUNT_SESSIONS && accountIdentity && <section id="cupcake-live-call" className="cc-call-overlay cc-call-overlay--orb" hidden={!compactCall} aria-label="Live conversation"
      onKeyDown={event => { if (event.key === 'Escape') {event.stopPropagation();closeCompact();} }}>
      <header><h2 className={coach?"cc-call-coach":"cc-account-nav-sr-only"} ref={callHeading} tabIndex={-1}>Live with {assistantName}</h2><button type="button" aria-label="Minimize call" onClick={closeCompact}><Minus size={20} aria-hidden="true"/></button></header>
      {talkPreview && <CompactVoiceOrb phase={quoteState.state==='checking'?'checking':'idle'}
        assistantName={assistantName} idleMessage={quoteState.state==='unavailable'?quoteState.message:voiceNotice} muted={false} remaining={null} wrappingUp={false}
        recovery={<div className="cc-action-row"><button type="button" className="cc-primary" disabled={talkDisabled} onClick={event=>{
          if (!event.isTrusted || talkDisabled) return;
          dismissShortcut();
          openTalkFromTap(event);
        }}>{quoteState.state==='unavailable'?'Check voice':'Start conversation'}</button>
          {quoteState.state==='unavailable' && <button type="button" className="cc-secondary" onClick={typeInstead}>Type instead</button>}
        </div>}/>}
      <div ref={setCompactHost} hidden={talkPreview}/>
    </section>}{ACCOUNT_SESSIONS && accountIdentity ? (
      <AccountNavigation assistantName={assistantName} coachName={coach?.[1]}
        activePage={navigationScreen === 'feed' || navigationScreen === 'snap' || navigationScreen === 'fitness' || navigationScreen === 'clock' ? navigationScreen : undefined}
        onPage={page => {
          const emptyToday = page === 'feed' && recap?.day === nutritionDay() && recap.mealsToday === 0;
          cue(emptyToday ? 'empty' : 'open');
          if (page === 'snap') requestFoodCamera();
          setTab(page);
        }}
        onTalk={openTalkFromTap}
        voiceNotice={voiceNotice} talkDescriptionId="cupcake-voice-terms" talkDisabled={talkDisabled} talkOpen={compactCall} voiceState={activity.voiceState}/>
    ) : <nav className="cc-nav" aria-label={assistantName}><div>{tabs.map(({key,label,Icon}) =>
      <button key={key} data-nav={key} type="button" aria-current={key !== 'chat' && navigationScreen === key ? 'page' : undefined}
        aria-controls={key === 'chat' ? 'cupcake-assistant' : undefined} aria-expanded={key === 'chat' ? assistantOpen : undefined}
        onClick={() => { if (key === 'chat') { if (assistantOpen) setTab(returnTab.current); else openAssistantMode(assistantMode); } else setTab(key); }}>
        <Icon size={22} aria-hidden="true"/><span className="cc-nav-label">{label}</span>
      </button>)}</div></nav>}{ACCOUNT_SESSIONS && accountIdentity && <div ref={setReceiptHost}/>}
  </div>;
};

/** One headline weight (shared rule across TodayDashboard & TodayWeight: latest dated reading wins, Robyn's assessment first on a same-day tie), with date and source; other readings are detail. */
function TodayWeight({onOpen}:{onOpen:()=>void}) {
 const [weightPage,setWeightPage]=useState<WeightPage|null>(null),[body,setBody]=useState<Body|null>(null),[error,setError]=useState(false),[scaleError,setScaleError]=useState(false),[loading,setLoading]=useState(true),[changed,setChanged]=useState(0);
 useDataChanged(['weight'],()=>setChanged(n=>n+1));
 useEffect(()=>{let live=true;void Promise.allSettled([loadWeightPage(),libraryRequest<{body:Body}>({action:'body_headline_get'})]).then(([w,b])=>{if(!live)return;
  if(w.status==='fulfilled')setWeightPage(w.value);
  if(b.status==='fulfilled')setBody(b.value.body||null);setScaleError(w.status==='rejected');setError(w.status==='rejected'&&b.status==='rejected');setLoading(false);});return()=>{live=false;};},[changed]);
 const scaleDesc=React.useMemo(()=>[...normalizeWeightMeasurements(weightPage)].reverse(),[weightPage]);
 const headline=React.useMemo(()=>{const hb=body?.weight&&body.weight.source!=='scale'?body.weight:null;return resolveHeadlineWeight(weightPage,body?{...body,weight:hb}:null);},[weightPage,body]);
 const md=(iso:string)=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric'}).format(new Date(iso+'T12:00:00Z'));
 const latest=headline?.scaleRecord||null;
 const weekAgo=latest&&scaleDesc.length?scaleDesc.find(m=>{const d=Date.parse(latest.measuredAt)-Date.parse(m.measuredAt);return d>=6.5*864e5&&d<=10*864e5;}):undefined;
 const change=headline&&!headline.isScale
   ? (headline.deltaLb!=null&&headline.deltaRef?{v:headline.deltaLb,ref:headline.deltaRef}:null)
   : latest&&weekAgo?{v:Math.round((latest.weightLb-weekAgo.weightLb)*10)/10,ref:'a week earlier'}:null;
 const others=headline?.others||[];
 const age=latest?weightAge(latest.measuredAt):null;
 const trend=scaleDesc.length?scaleDesc.filter(m=>Date.parse(scaleDesc[0].measuredAt)-Date.parse(m.measuredAt)<=30*864e5).map(m=>m.weightLb).reverse():[];
 return <button className="cc-dashboard-card cc-weight-card" onClick={onOpen} data-empty={!loading&&!error&&!scaleError&&!headline?'':undefined}><span className="cc-weight-eyebrow"><ToneIcon tone="weight"/>Weight</span>{trend.length>2&&<span className="cc-weight-spark"><Sparkline values={trend}/><small>Scale · 30 days</small></span>}
  <strong className={!headline?'cc-weight-none':undefined}>{loading?'Loading weight…':error?'Weight unavailable':headline?`${headline.valueLb.toFixed(1)} lb`:scaleError?'Scale weight unavailable':'No weigh-in yet'}</strong>
  <span>{headline?(!headline.isScale?`${headline.label} · ${md(headline.dateIso)}`:`${weightProvenanceLabel(latest!.basis,latest!.source)} · ${weightTime(latest!.measuredAt)}${age?` · ${age}`:''}`):error||scaleError?'Open history to retry':'Step on the scale and it’ll show here.'}</span>
  {change&&<span className={`cc-weight-change ${change.v<0?'cc-good':change.v>0?'cc-bad':''}`}>{change.v>0?'▲ +':change.v<0?'▼ −':'= '}{Math.abs(change.v).toFixed(1)} lb vs {change.ref}</span>}
  {others.length>0&&<span className="cc-weight-others">Other readings: {others.join(' · ')}</span>}
  {!loading&&!error&&<span className="cc-weight-more">View history →</span>}</button>;
}

/** Today's spend for the dashboard line: the feed's own day total when it reports one, otherwise the sum of today's saved USD purchases. */
function todaySpend(items:FeedItem[]|null,feed:{total:number|null;source:string;checkedAt:number}|null,failed:boolean,refresh:()=>void,open:()=>void):TodaySpend{
  const purchases=(items||[]).filter(it=>it.type==='purchase'&&typeof it.amount==='number'&&(!it.currency||it.currency==='USD'));
  const last=purchases.reduce<FeedItem|null>((a,b)=>!a||String(b.time||'')>String(a.time||'')?b:a,null);
  const summed=purchases.length?purchases.reduce((s,it)=>s+(it.amount as number),0):null;
  return {amount:feed?.total??summed,count:purchases.length,lastTime:last?.time||null,lastTitle:last?.title||null,source:feed?.source||'',checkedAt:feed?.checkedAt??null,loading:items===null&&!failed,failed,onRefresh:refresh,onOpen:open};
}
function TodayHome({onAndroidSteps,coachPicker,scoreShortcut,onOpenSleep,coachingStyle,onRecapSnapshot,weighRequest,onWeighRequestHandled,setTab,onTalk,talkDisabled,onOpenWeight,setQuickAction,openTalkAbout,accountName,assistantName='Cupcake',persona,missedCallsCount=0}:{onAndroidSteps?:()=>void;coachPicker?:CoachPicker;scoreShortcut?:ScoreShortcut;onOpenSleep:(date:string)=>void;coachingStyle:TodayTone|null;onRecapSnapshot:(snapshot:TodayRecapSnapshot)=>void;weighRequest:number;onWeighRequestHandled:()=>void;accountName?:string;assistantName?:string;persona?:Parameters<typeof AssistantPortrait>[0]['persona'];missedCallsCount?:number;talkDisabled:boolean;onTalk:React.MouseEventHandler<HTMLButtonElement>;setTab:(tab:TabKey)=>void;onOpenWeight?:()=>void;setQuickAction:(action:'tip'|'reset'|null)=>void;openTalkAbout:(entry:DashboardEntry)=>void}) {
  const [items,setItems]=useState<FeedItem[]|null>(null);
  const [err,setErr]=useState(false);
  const [coverage,setCoverage]=useState('');
  const [spendFeed,setSpendFeed]=useState<{total:number|null;source:string;checkedAt:number}|null>(null);
  const [selected,setSelected]=useState<DashboardEntry|null>(null);
  const [selectedMeal,setSelectedMeal]=useState<string|null>(null);
  const nutrition=useNutritionData();
  const exercise=useTodayExercise();
  // The summary and expanded energy chart share the same winner and refresh.
  const stepHistory = useStepsHistory(nutritionDay(new Date(useNowMinute(null))), 13);
  const [logExerciseRequest,setLogExerciseRequest]=useState(0);
  const [mealCameraOpen,setMealCameraOpen]=useState(false);
  const launchAccountCamera = useAccountCamera();
  function openMealCamera() {
    const source = document.activeElement;
    if (launchAccountCamera && source instanceof HTMLElement) launchAccountCamera(source,todayFoodContext(nutrition.history,nutrition.settings));
    else setMealCameraOpen(true);
  }
  const simpleToday = useSimpleToday() && ACCOUNT_SESSIONS;
  const [fullDetails,setFullDetails]=useState(false);
  // Back restores the same Today disclosure. Steps is now above that disclosure.
  const [simpleDetails,setSimpleDetails]=useState(()=>window.history.state?.cupcakeTodayMore===sessionSnapshot().generation);
  const toggleDetails=()=>{
    history.replaceState({...historyBase(),cupcakeTodayMore:simpleDetails ? null : sessionSnapshot().generation},'');
    setSimpleDetails(!simpleDetails);
  };
  const [foldOpen,setFoldOpen]=simpleToday?[simpleDetails,setSimpleDetails]:[fullDetails,setFullDetails];
  const timelineItems=React.useMemo(()=>items?(ACCOUNT_SESSIONS?items:mergeTimelineItems(items,exerciseTimelineItems(exercise.entries))):null,[items,exercise.entries]);
  const loadId=useRef(0);
  const load=useCallback(()=>{
    const request=++loadId.current;
    setErr(false);setItems(null);
    feedRequest(ACCOUNT_SESSIONS ? {start:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago'}).format(new Date()),end:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago'}).format(new Date())} : {})
      .then(d=>{if(request===loadId.current){setItems(d.items);setCoverage(feedCoverage(d));setSpendFeed({total:typeof d.totals?.spendUsd==='number'?d.totals.spendUsd:null,source:d.coverage?.spendSource||'',checkedAt:Date.now()});}})
      .catch(()=>{if(request===loadId.current)setErr(true);});
  },[]);
  useEffect(()=>{load();const ref=loadId;return()=>{ref.current++;};},[load]);
  // A change confirmed from the assistant chat refreshes Today without a page reload.
  useDataChanged(['food','exercise','weight','outcome','purchase','glucose'],load);
  // Account feed owns the timeline snapshot. Confirmed workout changes refresh it
  // instead of replacing complete feed rows with the independent capped list.
  const exerciseWithRefresh=ACCOUNT_SESSIONS?{...exercise,add:(entry:Parameters<typeof exercise.add>[0])=>{exercise.add(entry);load();},remove:(id:string)=>{exercise.remove(id);load();}}:exercise;
  const loadMeal=useCallback(async(mealId:string)=>(await libraryRequest<{meal:FoodMeal}>({action:'food_get',mealId})).meal,[]);
  const needs=Math.max(items?mealsNeedingOk(items):0,nutrition.history?.pendingCount||0);
  const toEntry=(it:FeedItem|PulseItem,i:number):DashboardEntry=>({id:it.id||`${it.type}-${it.ts||i}`,type:it.type,date:it.date,time:it.time,title:it.title,body:it.body,calories:it.calories,amount:it.amount,currency:it.currency,details:it.details,icon:it.icon});
  const openItem=(it:FeedItem|PulseItem,i:number)=>{if(it.type==='food'&&typeof it.details?.mealId==='string')setSelectedMeal(it.details.mealId);else setSelected(toEntry(it,i));};
  const hour=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',hourCycle:'h23'}).format(new Date()));
  const greeting=hour<5?'Up late':hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';
  const dateLine=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',weekday:'long',month:'long',day:'numeric'}).format(new Date());
  // One time-of-day nudge, only when the food log is loaded and no meal was logged in the last three hours.
  const mealWindow=hour>=7&&hour<10?'Breakfast':hour>=11&&hour<14?'Lunch':hour>=17&&hour<21?'Dinner':null;
  const lastMeal=ACCOUNT_SESSIONS&&nutrition.history?lastLoggedMeal(nutrition.history.meals):null;
  const nextUp=ACCOUNT_SESSIONS&&nutrition.history&&mealWindow&&(!lastMeal||Date.now()-Date.parse(lastMeal.consumedAt||'')>3*36e5)?mealWindow:null;
  return <>
    {ACCOUNT_SESSIONS&&<SectionBoundary label="Today at a glance"><TodayDashboard onAndroidSteps={onAndroidSteps} stepsHistory={stepHistory} coachPicker={coachPicker} scoreShortcut={scoreShortcut} coachingStyle={coachingStyle} onRecapSnapshot={onRecapSnapshot} weighRequest={weighRequest} onWeighRequestHandled={onWeighRequestHandled} name={accountName?.split(/[\s@]/)[0]||'there'} assistantName={assistantName} sassy={persona==='cupcake'} spend={todaySpend(items,spendFeed,err,load,()=>openLibraryReceipts({bank:true}))} nutrition={nutrition} mealHint={nextUp||null} missedCallsCount={missedCallsCount}
      more={simpleToday?{open:foldOpen,toggle:toggleDetails}:undefined}
      onCamera={openMealCamera} onTalk={onTalk} talkDisabled={talkDisabled} onRecord={()=>setTab('record')} onExercise={()=>{setFoldOpen(true);setLogExerciseRequest(n=>n+1);}}
      onTip={()=>setQuickAction('tip')} onOpenFood={()=>setTab('snap')} onOpenClock={()=>setTab('clock')} onOpenHistory={()=>setTab('week')} onOpenWeight={onOpenWeight} onOpenSleep={onOpenSleep} onOpenFitness={()=>setTab('fitness')}/></SectionBoundary>}
    {ACCOUNT_SESSIONS&&<MealCamera open={mealCameraOpen} context={todayFoodContext(nutrition.history,nutrition.settings)} onOpenFoodLog={()=>setTab('snap')} onClose={()=>setMealCameraOpen(false)} onPhoto={file=>{queueAccountMealPhoto(file);setTab('snap');}}/>}
    {!ACCOUNT_SESSIONS&&<div className="cc-welcome cc-welcome-compact"><div><span className="cc-eyebrow">{dateLine}</span><h2>{greeting}, {accountName||'Matt'}.</h2><p>What are we conquering—or confessing?</p></div>
      {ACCOUNT_SESSIONS?<div className="cc-quick cc-quick-account" role="group" aria-label="Quick actions"><button className="cc-primary" disabled={talkDisabled} aria-describedby="cupcake-voice-terms" onClick={onTalk}><Headphones size={20}/><span>Let's talk</span></button><button className="cc-secondary" onClick={event=>{event.currentTarget.focus({preventScroll:true});openMealCamera();}}><Camera size={20}/><span>Meal photo</span></button><button className="cc-secondary" onClick={()=>setTab('record')}><Mic size={20}/><span>Record</span></button><button className="cc-secondary" aria-label="Log exercise" onClick={()=>{setFoldOpen(true);setLogExerciseRequest(n=>n+1);}}><Dumbbell size={20}/><span>Exercise</span></button><button className="cc-text-button cc-quick-tip" onClick={()=>setQuickAction('tip')}><Lightbulb size={16}/><span>Quick tip</span></button><MealCamera open={mealCameraOpen} onClose={()=>setMealCameraOpen(false)} onPhoto={file=>{queueAccountMealPhoto(file);setTab('snap');}}/></div>
      :<div className="cc-quick" role="group" aria-label="Quick actions"><button className="cc-primary" onClick={()=>setTab('talk')}><Headphones size={18}/>Let's talk</button><button className="cc-secondary" onClick={()=>setTab('record')}><Mic size={18}/><span>Record</span></button><button className="cc-secondary" onClick={()=>{try{personalStorage('sessionStorage').setItem('cupcake-food-capture','1');}catch{/* Capture remains reachable from Food. */}setTab('snap');}}><Camera size={18}/><span>Food photo</span></button><button className="cc-secondary cc-quick-pill" onClick={()=>setLogExerciseRequest(n=>n+1)}><Dumbbell size={18}/><span>Log exercise</span></button><button className="cc-secondary cc-quick-pill" onClick={()=>setQuickAction('tip')}><Lightbulb size={18}/><span>Quick tip</span></button></div>}</div>}
    {!ACCOUNT_SESSIONS&&<SectionBoundary label="Saves"><SavesHero todayItems={items} nutrition={nutrition} onOpenWins={()=>setTab('week')} onTalkAbout={it=>openTalkAbout(toEntry(it,0))} onOpenItem={openItem}/></SectionBoundary>}
    {needs>0&&<button type="button" className="cc-card cc-needs-ok" onClick={()=>{try{personalStorage('sessionStorage').setItem('cupcake-food-review','1');}catch{/* The food screen still lists meals that need a decision. */}setTab('snap');}}>{needs===1?'1 food photo needs attention':`${needs} food photos need attention`}</button>}
    {!ACCOUNT_SESSIONS&&nextUp&&<div className="cc-card cc-next-up" role="note" aria-label="Next up"><div><span className="cc-eyebrow">Next up · {nextUp}</span><p><strong>{nextUp} time.</strong> Snap your plate when it lands and it’s logged for you.</p></div><button type="button" className="cc-primary" onClick={()=>setMealCameraOpen(true)}><Camera size={18}/>Meal photo</button></div>}
    <div className={`cc-today-grid${foldOpen?' is-fold-open':''}`} id="today-extra-details" hidden={simpleToday&&!foldOpen}>
    {ACCOUNT_SESSIONS&&<h3 className="cc-notyet-head">Not logged yet</h3>}
    {ACCOUNT_SESSIONS&&!simpleToday&&<button type="button" className="cc-notyet-toggle" aria-expanded={foldOpen} onClick={()=>setFoldOpen(open=>!open)}><span>{ACCOUNT_SESSIONS?'More detail':'Not logged yet'}</span><small>{foldOpen?'Hide':'Show'}</small></button>}
    {ACCOUNT_SESSIONS&&<SectionBoundary label="Saves"><SavesHero todayItems={items} nutrition={nutrition} onOpenWins={()=>setTab('week')} onTalkAbout={it=>openTalkAbout(toEntry(it,0))} onOpenItem={openItem}/></SectionBoundary>}
    {ACCOUNT_SESSIONS&&<SectionBoundary label="Apple Health uploads"><AccountHealthSyncCard/></SectionBoundary>}
    <SectionBoundary label="Food today"><NutritionTodayCard {...nutrition} compact={ACCOUNT_SESSIONS} onRetry={()=>void nutrition.reload()} onOpenMeal={setSelectedMeal} onOpenCalendar={()=>setTab('snap')}/></SectionBoundary>
    <section className="cc-card cc-signals"><div className="cc-heading-row"><h3 className="cc-card-title"><ToneIcon tone="summary"/>Timeline</h3><button className="cc-text-button" onClick={()=>setTab('week')}>All signals</button></div>
      {err?<div className="cc-signal-error"><p role="alert">{ACCOUNT_SESSIONS?ACCOUNT_UNAVAILABLE:'Cupcake couldn’t load your latest signals. Check your connection.'}</p><button type="button" className="cc-secondary" onClick={load}>Retry</button></div>:!timelineItems?<Spinner/>:!timelineItems.length?<Empty text={ACCOUNT_SESSIONS?"Nothing logged yet today.":"Nothing yet today. Purchases, calls, meals and workouts show up here as they happen. Older history is in Wins & losses."}/>:<Timeline items={timelineItems} onOpen={openItem} onAll={()=>setTab('week')} formatClock={it=>it.time?signalClock(it.time,it.date,it.ts):''}/>}
      {ACCOUNT_SESSIONS&&coverage&&<details className="cc-coverage-details"><summary>Data coverage</summary><p className="cc-muted cc-small">{coverage}</p></details>}
      {!ACCOUNT_SESSIONS&&!err&&timelineItems&&(exercise.status==='error'||exercise.status==='unavailable')&&<p className="cc-muted cc-small" role="status">{exercise.status==='error'?'Workouts couldn’t load, so any logged today are missing from this timeline.':'Workouts are not available from the library, so they are not shown here.'}</p>}
    </section>
    <SectionBoundary label="Energy"><TodayEnergy stepsHistory={stepHistory} items={items} nutrition={nutrition} exercise={exerciseWithRefresh} openLogRequest={logExerciseRequest}/></SectionBoundary>
    {ACCOUNT_SESSIONS&&<SectionBoundary label="Workout plan"><AccountWorkoutPlan/></SectionBoundary>}
    <SignalSheet open={!!selected} label={selected?.type==='intervention'?'Call details':'Details'} onClose={()=>setSelected(null)}>{selected&&<SignalDetail entry={selected} backLabel="Back to Today" onBack={()=>setSelected(null)} loadMeal={loadMeal} updateIntervention={updateIntervention} onUpdated={()=>{setSelected(null);load();}} onTalkAbout={entry=>{setSelected(null);openTalkAbout(entry);}}/>}</SignalSheet>
    <SavedMealDialog mealId={selectedMeal} meals={nutrition.history?.meals||[]} onSelect={setSelectedMeal} onClose={()=>setSelectedMeal(null)}/>
    {!ACCOUNT_SESSIONS&&<SectionBoundary label="Weight"><TodayWeight onOpen={onOpenWeight||(()=>setTab('week'))}/></SectionBoundary>}
    <SectionBoundary label="Body assessment"><BodyAssessmentCard/></SectionBoundary>
    </div>
  </>;
}

// ---------- CHAT ----------
const ChatView = QuickChat;

// ---------- SNAP (food photo) ----------
const SnapView: React.FC<{ onBack?: () => void; followupActive?: boolean }> = ({ onBack, followupActive }) => {
  const nutrition = useNutritionData();
  const reloadNutrition = nutrition.reload;
  const [selectedSavedMeal,setSelectedSavedMeal] = useState<string|null>(()=>new URLSearchParams(window.location.search).get('meal'));
  const [captureOpen,setCaptureOpen] = useState(()=>{try{const open=personalStorage('sessionStorage').getItem('cupcake-food-capture')==='1';personalStorage('sessionStorage').removeItem('cupcake-food-capture');return open;}catch{return false;}});
  const captureSection = useRef<HTMLDetailsElement>(null);
  useEffect(()=>{if(captureOpen)captureSection.current?.scrollIntoView({block:'start'});},[captureOpen]);
  const [preview, setPreview] = useState<string | null>(null);
  const [photoTime, setPhotoTime] = useState('');
  const [reviewBeforeLog, setReviewBeforeLog] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const mealTrigger = useRef<HTMLElement | null>(null);
  const [note, setNote] = useState('');
  const [consumedAt, setConsumedAt] = useState('');
  const [confirmedConsumed, setConfirmedConsumed] = useState(false);
  const [result, setResult] = useState<FoodResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [portionNote, setPortionNote] = useState('');
  const [error, setError] = useState('');
  const [recentMeals, setRecentMeals] = useState<FoodMeal[]>([]);
  const recentMealsRequest = useRef(0);
  const [reviewFirst] = useState(foodReviewFirst);
  const fileRef = useRef<HTMLInputElement>(null); const cameraRef = useRef<HTMLInputElement>(null);

  // The account nutrition hook already reloads on mount and on each confirmed
  // food change. The separate photo queue should not start a second history read.
  const loadRecentMeals = useCallback(async (refreshTotals = true) => {
    const request = ++recentMealsRequest.current;
    try {
      const data = await libraryRequest<{ meals: FoodMeal[] }>({ action: 'food_list', limit: 200 });
      if (request !== recentMealsRequest.current) return;
      setRecentMeals(data.meals || []);
      if (refreshTotals) void reloadNutrition();
    } catch (e) {
      if (request === recentMealsRequest.current) setError(e instanceof Error ? e.message : 'Recent food photos are unavailable.');
    }
  }, [reloadNutrition]);
  const invalidateRecentMeals = useCallback(() => { recentMealsRequest.current++; }, []);
  useEffect(() => { void loadRecentMeals(false); return invalidateRecentMeals; }, [loadRecentMeals, invalidateRecentMeals]);
  useDataChanged(['food'], () => { void loadRecentMeals(false); });

  const onFile = (f: File) => {
    if (ACCOUNT_SESSIONS || busy) return;
    setError(''); setBusy(true);
    setConfirmedConsumed(false); setConsumedAt(''); setPortionNote('');
    const at = new Date(f.lastModified >= 946684800000 && f.lastModified <= Date.now() ? f.lastModified : Date.now()).toISOString();
    setPhotoTime(at); setDetailsOpen(true); setResult(null);
    void prepareFoodImage(f).then(async image => { setPreview(image); await analyze(image, at); }).catch(e => setError(e instanceof Error ? e.message : 'Could not prepare that image.')).finally(() => setBusy(false));
  };

  const analyze = async (photo?: string, at = photoTime) => {
    if (ACCOUNT_SESSIONS) return;
    const image = photo || preview;
    if (!image || (busy && !photo)) return;
    setDetailsOpen(true); setConsumedAt(at);
    setBusy(true); setResult(null); setError(''); setConfirmedConsumed(false); setPortionNote('');
    try { const data = await libraryRequest<FoodResult>({ action: 'food_analyze', image, note, estimateVisiblePortion: true, reviewOnly: true, autoLog: !reviewBeforeLog, confirmConsumed: !reviewBeforeLog, consumedAt: at }, { foodGesture: true }); setResult(data); if (data.logError) setError(data.logError); void loadRecentMeals(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Food analysis failed. The original image remains on this device.'); }
    finally { setBusy(false); }
  };

  const retry = async () => { const mealId = result?.meal?.id; if (ACCOUNT_SESSIONS || !mealId || busy) return; setBusy(true); setError(''); try { setResult(await libraryRequest<FoodResult>({ action: 'food_retry', mealId }, { foodGesture: true })); void loadRecentMeals(); } catch (e) { setError(e instanceof Error ? e.message : 'Retry failed.'); } finally { setBusy(false); } };
  const refine = async () => { const mealId = result?.meal?.id; if (ACCOUNT_SESSIONS || !mealId || !portionNote.trim() || busy) return; setBusy(true); setError(''); setConfirmedConsumed(false); try { setResult(await libraryRequest<FoodResult>({ action: 'food_refine', mealId, note: portionNote.trim(), consumedPortions: { note: portionNote.trim() }, reviewOnly: true, autoLog: false }, { foodGesture: true })); setPortionNote(''); void loadRecentMeals(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not update the portion estimate.'); } finally { setBusy(false); } };
  const openMeal = async (mealId: string) => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const { meal } = await libraryRequest<{ meal: FoodMeal }>({ action: 'food_get', mealId });
      setResult({ meal }); setPreview(null); setPortionNote(''); setConfirmedConsumed(false);
      setConsumedAt(meal.pendingConsumedAt || meal.photoTakenAt || meal.createdAt || ''); setDetailsOpen(true);
      if (mealIsCounted(meal)) {
        setRecentMeals(current => current.filter(entry => entry.id !== mealId));
        void loadRecentMeals();
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load that saved meal.'); }
    finally { setBusy(false); }
  };

  const logMeal = async () => {
    if (ACCOUNT_SESSIONS) return;
    const meal = result?.meal; if (!meal || busy || portionNote.trim() || !confirmedConsumed || (!consumedAt && !meal.pendingConsumedAt)) return;
    setBusy(true); setError('');
    let attemptedAt = meal.pendingConsumedAt || '';
    try {
      const timestamp = Date.parse(meal.pendingConsumedAt || consumedAt);
      if (!Number.isFinite(timestamp) || timestamp > Date.now()) throw new Error('Choose a valid time when you ate this meal, no later than now.');
      const at = new Date(timestamp).toISOString();
      attemptedAt = at;
      setResult(current => current?.meal ? { ...current, meal: { ...current.meal, pendingConsumedAt: at } } : current);
      setResult(await libraryRequest<FoodResult>({ action: 'food_log', mealId: meal.id, confirmConsumed: true, consumedAt: at }, { foodGesture: true }));
      void loadRecentMeals();
    }
    catch (e) {
      const retainedAt = e instanceof LibraryApprovalCancelled ? meal.pendingConsumedAt || '' : attemptedAt;
      if (e instanceof LibraryApprovalCancelled && !meal.pendingConsumedAt) {
        setConfirmedConsumed(false);
        setResult(current => current?.meal ? { ...current, meal: { ...current.meal, pendingConsumedAt: undefined } } : current);
      }
      setError(e instanceof Error ? e.message : 'Your food log could not be confirmed. Retry the same meal; it will not be counted twice.');
      try { const current = await libraryRequest<{meal: FoodMeal}>({ action: 'food_get', mealId: meal.id }); setResult({ meal: { ...current.meal, ...(!current.meal.sheetLoggedAt && retainedAt ? { pendingConsumedAt: current.meal.pendingConsumedAt || retainedAt } : {}) } }); } catch { /* Keep the attempted time until the server can confirm it. */ }
    }
    finally { setBusy(false); }
  };

  const suggestedPhotoTime = photoConsumedAt(result?.meal?.photoTakenAt || result?.meal?.createdAt);
  const countedResult = result?.meal && mealIsCounted(result.meal) ? result.meal : null;
  const pendingMeals = recentMeals.filter(meal => !mealIsCounted(meal));
  const mealRow = (meal: FoodMeal) => <button type="button" className="cc-snap-recent-item" key={meal.id} disabled={busy} aria-expanded={detailsOpen && result?.meal?.id === meal.id} onClick={event => { mealTrigger.current = event.currentTarget; if (detailsOpen && result?.meal?.id === meal.id) setDetailsOpen(false); else void openMeal(meal.id); }}><span><strong>{meal.description || 'Food photo'}</strong><small>{meal.createdAt ? new Date(meal.consumedAt || meal.photoTakenAt || meal.createdAt).toLocaleString() : 'Saved meal'} · {recentMealStatus(meal)} · not in calorie totals</small></span><span>{meal.total?.calories ?? '—'} kcal</span></button>;
  const mealQueue = pendingMeals.length ? <section className="cc-snap-queue" aria-label="Photos to check"><div className="cc-heading-row"><h3>{pendingMeals.length} {pendingMeals.length === 1 ? 'photo' : 'photos'} to check</h3><button className="cc-text-button" disabled={busy} onClick={() => void loadRecentMeals()}>Refresh</button></div><p className="cc-muted cc-small">These photos need a nutrition estimate or a logging retry. Open one to see what is missing.</p>{pendingMeals.map(mealRow)}</section> : null;
  const cameraBlock = <>
    <div className="cc-food-default"><p><strong>Full photo = full meal</strong><br/><small>Photos log automatically at the photo file’s time. Unknown nutrition stays marked as missing.</small></p><label><input aria-label="Review before logging" type="checkbox" disabled={busy} checked={reviewBeforeLog} onChange={e => setReviewBeforeLog(e.target.checked)}/>Review portions or change the time before logging</label><input aria-label="Food note" value={note} disabled={busy} onChange={e => setNote(e.target.value)} placeholder="Optional: half the rice, sugar-free drink…" className="w-full bg-white/[0.06] border border-white/10 rounded-full px-4 py-3 text-sm"/></div>
    <div className="cc-food-capture"><Camera size={30}/><div><p>Take a photo of what you ate</p><small>Calories and nutrients are estimates.</small></div></div>
    <div className="cc-snap-actions"><button type="button" className="cc-primary" disabled={busy} onClick={event => { mealTrigger.current = event.currentTarget; cameraRef.current?.click(); }}><Camera size={17}/>Take photo</button><button type="button" className="cc-secondary" disabled={busy} onClick={event => { mealTrigger.current = event.currentTarget; fileRef.current?.click(); }}>Choose existing photo</button></div>
    {busy && <p role="status">Preparing your meal and saving its estimate…</p>}
  </>;

  return (
    <div className="space-y-4">
      <div className="cc-snap-head">
        {/* The account app's tab bar already has Today; the link only repeated it. */}
        {!ACCOUNT_SESSIONS && <button type="button" className="cc-text-button" onClick={() => onBack?.()}><ArrowLeft size={17}/>Back to Today</button>}
        <h2 className="cc-snap-title">Food</h2>
      </div>
      <AccountFoodSections>
      {reviewFirst && mealQueue}
      {ACCOUNT_SESSIONS ? <AccountPhotoMeal onOpenMeal={setSelectedSavedMeal} followupActive={followupActive}/> : <details className="cc-card cc-food-capture-panel" ref={captureSection} open={captureOpen} onToggle={event=>setCaptureOpen(event.currentTarget.open)}><summary>Log a food photo</summary>{cameraBlock}</details>}
      {ACCOUNT_SESSIONS && <AccountManualMeal/>}
      <NutritionWorkspace {...nutrition} onOpenMeal={setSelectedSavedMeal} onSaveSettings={nutrition.saveSettings} onRetry={()=>void nutrition.reload()} onOpenCapture={ACCOUNT_SESSIONS ? undefined : ()=>{setCaptureOpen(true); requestAnimationFrame(()=>captureSection.current?.scrollIntoView({behavior:'smooth',block:'start'}));}}/>
      <SavedMealDialog mealId={selectedSavedMeal} meals={nutrition.history?.meals||[]} onSelect={setSelectedSavedMeal} onClose={()=>setSelectedSavedMeal(null)}/>
      {!reviewFirst && mealQueue}
      {!ACCOUNT_SESSIONS && <><input ref={cameraRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={(e) => { if (e.target.files?.[0]) onFile(e.target.files[0]); e.currentTarget.value = ''; }} />
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { if (e.target.files?.[0]) onFile(e.target.files[0]); e.currentTarget.value = ''; }} /></>}
      {error && !detailsOpen && <p className="text-sm text-rose-200" role="alert">{error}</p>}

      {preview && !result && !busy && (
        <>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (optional)…"
            className="cc-food-note w-full bg-white/[0.06] border border-white/10 rounded-full px-4 py-3 text-sm placeholder:text-white/30" />
          <button onClick={() => void analyze()} disabled={busy}
            className="cc-food-retry w-full py-3.5 rounded-full font-semibold flex items-center justify-center gap-2 disabled:opacity-50">
            {busy ? <><Loader2 className="animate-spin" size={18} /> Preparing…</> : 'Retry food analysis'}
          </button>
        </>
      )}

      <MealDialog returnFocus={mealTrigger} open={detailsOpen} onClose={() => setDetailsOpen(false)}>
      {busy && !result && <p role="status">Estimating and saving your meal… You can close this window while it finishes.</p>}
      {error && <p role="alert" className="text-sm text-rose-200">{error}</p>}
      {preview && <img src={preview} alt="Your food photo" className="cc-snap-preview"/>}
      {result && (
        <div className="cc-food-result border rounded-2xl p-4">
          <p className="cc-food-result-accent font-semibold">{result.meal?.description || result.Description || result.description || 'Food photo'}</p>
          <p className="text-xs text-white/60 mt-2">Estimated nutrition for the portions below.</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-center">
            <Stat label="Calories" value={result.meal?.total?.calories ?? result.Calories ?? result.calories} />
            <Stat label="Total carbs (g)" value={result.meal?.total?.carbs_g ?? result.Carbs ?? result.carbs_g} />
            <Stat label="Sugar (g)" value={result.meal?.total?.sugar_g ?? result.Sugar ?? result.sugar_g} />
            <Stat label="Protein (g)" value={result.meal?.total?.protein_g ?? result.Protein ?? result.protein_g} />
          </div>
          {result.meal?.calorieRange && <p className="cc-food-result-accent text-xs mt-3">Estimated range: {result.meal.calorieRange.low}–{result.meal.calorieRange.high} kcal. Photo estimates depend on portion size and ingredients.</p>}
          {result.meal?.lookupWarnings?.map(warning => <p className="text-xs text-amber-200 mt-3" key={warning}>Variant warning: {warning}</p>)}
          {!ACCOUNT_SESSIONS && result.meal?.status === 'ready' && !result.meal.sheetLoggedAt && !result.meal.pendingConsumedAt && <>{result.meal.needsClarification && <p className="text-xs text-amber-200 mt-3">Review needed: {result.meal.clarification || 'Some portions were unclear.'}</p>}<p className="text-xs text-white/60 mt-3">The photo estimate already uses the visible portions. Correct an item, amount, or product below, then review the updated estimate.</p><input aria-label="Portion corrections" disabled={busy} value={portionNote} onChange={e => { setPortionNote(e.target.value); setConfirmedConsumed(false); }} placeholder="e.g. Half the rice; the drink is sugar-free…" className="w-full bg-white/[0.06] border border-white/10 rounded-full px-4 py-3 text-sm mt-3" /><button className="cc-secondary mt-3" disabled={busy || !portionNote.trim()} onClick={() => void refine()}>Apply correction & re-estimate</button></>}
          {!ACCOUNT_SESSIONS && result.meal?.status === 'analysis_failed' && <button className="cc-secondary mt-3" disabled={busy} onClick={() => void retry()}>Retry analysis</button>}
          {!!result.meal?.items?.length && <div className="cc-snap-items"><strong>Saved item estimates</strong>{result.meal.items.map(item => <div key={item.id}><span>{item.name}{item.quantity != null ? ` · ${item.quantity} ${item.unit || 'portion(s)'}` : ''}</span><small>{item.nutrition?.calories ?? '—'} kcal · {item.nutrition?.carbs_g ?? '—'} g total carbs · {item.nutrition?.sugar_g ?? '—'} g sugar · {item.provenance || 'estimate'}{item.variantWarning ? ` · ${item.variantWarning}` : ''}{item.calculation ? ` · ${item.calculation}` : ''}{item.portionAssumption ? ` · Assumes ${item.portionAssumption}` : ''}{item.sourceCitations?.map(source => /^https?:\/\//.test(source.url) ? <a key={source.url} href={source.url} target="_blank" rel="noreferrer"> · {source.title}</a> : null)}</small></div>)}</div>}
          {(result.meal?.totalIsPartial || (result.meal?.total && Object.values(result.meal.total).some(value => value == null))) && <p className="text-xs text-amber-200 mt-3">Partial estimate: some items or nutrients could not be estimated. Unknown values show —.</p>}
          {countedResult && <button className="cc-secondary mt-3" onClick={()=>{setDetailsOpen(false);setSelectedSavedMeal(countedResult.id);}}>Browse saved meal &amp; photo</button>}
          {countedResult ? <p className="text-xs text-emerald-300 mt-3" role="status">✓ Added to your food log · eaten {new Date(countedResult.consumedAt || countedResult.photoTakenAt || countedResult.createdAt || '').toLocaleString()} · included in that day’s calories{result.duplicate ? ' · already counted once' : ''}</p> : result.meal && (ACCOUNT_SESSIONS ? <p className="cc-muted mt-3">This saved photo is not in your calorie totals.</p> : <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
            <p className="text-sm text-amber-100" role="status">{result.meal.status === 'analysis_failed' ? 'Photo saved. Analysis failed—retry to get an estimate.' : result.meal.autoLogRequested && result.meal.needsClarification ? 'Meal photo saved as eaten. Nutrition is missing; it is not counted as zero calories.' : 'Photo saved privately. Not counted in your calorie totals yet.'}</p>
            {result.meal.status !== 'analysis_failed' && <p className="text-xs text-white/60">To give your OK: set when you ate it, check the box, then add it to your food log.</p>}
            {result.meal.total?.calories != null && !result.meal.needsClarification && !!result.meal.items?.length && result.meal.items.every(item => item.nutrition?.calories != null) && <>
              {suggestedPhotoTime && !result.meal.pendingConsumedAt && <button type="button" className="cc-secondary" disabled={busy} onClick={() => { setConsumedAt(suggestedPhotoTime); setConfirmedConsumed(false); }}>Use the photo time</button>}
              {result.meal.pendingConsumedAt ? <p className="text-xs text-white/60">Retrying the same meal time: {new Date(result.meal.pendingConsumedAt).toLocaleString()}</p> : <MealTimeInput key={result.meal.id} value={consumedAt} disabled={busy} onChange={value => { setConsumedAt(value); setConfirmedConsumed(false); }} />}
              <label className="cc-meal-consent"><input aria-label="Confirm consumed portions" type="checkbox" disabled={busy || !!portionNote.trim()} checked={confirmedConsumed} onChange={e => setConfirmedConsumed(e.target.checked)} />I ate these portions. Add this estimate to my calorie totals.</label>{portionNote.trim() && <p className="text-xs text-amber-200">Apply your correction, or clear it, before confirming these portions.</p>}
              <button type="button" className="cc-primary" disabled={busy || !!portionNote.trim() || !confirmedConsumed || (!consumedAt && !result.meal.pendingConsumedAt)} onClick={() => void logMeal()}>{busy ? 'Saving…' : 'Add to food log'}</button>
            </>}
          </div>)}

        </div>
      )}
      </MealDialog>
      </AccountFoodSections>
    </div>
  );
};

const Stat: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div className="bg-black/30 rounded-xl py-2">
    <div className="text-lg font-bold text-white">{value ?? '—'}</div>
    <div className="text-[10px] text-white/40">{label}</div>
  </div>
);

// ---------- WEEK ----------
const WeekView: React.FC<{ initialView?: 'weight' | null; onTalkAbout?: (entry: DashboardEntry) => void }> = ({ initialView = null, onTalkAbout }) => {
  const loadMeal = useCallback(async (mealId: string) => (await libraryRequest<{ meal: FoodMeal }>({ action: 'food_get', mealId })).meal, []);
  return <FeedDashboard loadStats={loadDashboardStats} loadMeal={loadMeal} updateIntervention={updateIntervention} onTalkAbout={onTalkAbout} initialView={initialView} />;
};

// ---------- shared ----------
const Spinner = () => <div className="flex justify-center py-16"><Loader2 className="animate-spin text-pink-400" size={28} /></div>;
const Empty: React.FC<{ text: string }> = ({ text }) => (
  <p className="cc-timeline-empty">{text}</p>
);

export { SnapView };
export default function CupcakeEntry() { useAccountInstallMetadata(); return ACCOUNT_SESSIONS ? <AccountSessionGate>{identity=><CupcakeGPT key={identity.account_id} accountIdentity={identity}/>}</AccountSessionGate> : <CupcakeGPT/>; }
