import { addDays, nutritionDay, validDay } from './nutritionModel';
import type { Period } from './spendingSummary';

export type SpendingQuestion = { date: string; period: Period; food: boolean; overview: boolean };

const when = /\b(today|yesterday|this week|last week|\d{4}-\d{2}-\d{2})\b/g;
const directQuestion = /^(?:how much(?: money)? (?:did|have) (?:i|we) (?:spend|spent)|what (?:did|have) (?:i|we) (?:spend|spent)|how much (?:is|was) (?:my|our) spending|how much(?= on food))/;
const reportRequest = /^(?:(?:what(?:'s| is| was)|show(?: me)?|give me|check) )?(?:(?:a|an|my|our|the) )?(?:(?:quick|total) )?(food )?(?:spending|spend|expenses)(?: update| summary| total)?/;
const supportedDetails = /^(?: (?:period|on food|for food|on everything|in total|overall|so far|total|on|for|during))*$/;
const quickUpdate = /^(?:(?:give me|show me|can i get|can you give me) (?:a |my )?)?(?:(?:quick|daily) (?:update|recap)|day recap)(?: (?:for )?today)?$/;

/** Interpret supported aggregate questions only. Never turn merchant-specific questions or requests to
 *  save records into an all-spending total. Bare "quick update" adds an on-screen card to the usual reply. */
export function spendingQuestion(message: string, now = new Date()): SpendingQuestion | null {
  const today = nutritionDay(now);
  const text = message.toLowerCase().trim().replace(/[’]/g,"'").replace(/^[\s]*(?:please|hey cupcake)[, ]+/,'')
    .replace(/[?!.,\s]+$/,'').replace(/\s+/g,' ');
  if (quickUpdate.test(text)) return { date:today, period:'day', food:false, overview:true };
  const ranges = text.match(when) || [];
  if (new Set(ranges).size > 1) return null;
  const query = text.replace(when,'period').replace(/^(?:give me|show me) (?:a |my )?(?:quick )?update on (?:my |our )?/, 'show my ');
  const head = directQuestion.exec(query) || reportRequest.exec(query);
  if (!head || !supportedDetails.test(query.slice(head[0].length).trimEnd())) return null;
  const dateRange = ranges[0] || 'today';
  const food = /\bfood\b/.test(query);
  if (dateRange === 'this week') return {date:today,period:'week',food,overview:false};
  if (dateRange === 'last week') {
    const weekday = new Date(today+'T12:00:00Z').getUTCDay();
    return {date:addDays(today,-(weekday || 7)),period:'week',food,overview:false};
  }
  const date = dateRange === 'yesterday' ? addDays(today,-1) : dateRange === 'today' ? today : dateRange;
  return validDay(date) && date <= today ? {date,period:'day',food,overview:false} : null;
}

/** Only a request about existing financial records may supply the model with purchase rows.
 *  A new cash expense or general recap needs no transaction history. */
export function asksForPurchaseRecords(text: string) {
  if (/\b(?:don't|don’t|do not|never|without)\s+(?:ever\s+)?(?:review|reconcil|match|look|show|list|check|access|share|send|use)/i.test(text)) return false;
  return /\b(?:review|reconcile|match|mark|find|look up|look at|show|list|check|flag|ignore|confirm|dispute)\b.{0,60}\b(?:purchase|transaction|bank charge|card charge|receipt)s?\b/i.test(text)
    || /\b(?:purchase|transaction|bank charge|card charge|receipt)s?\b.{0,55}\b(?:review|reconcile|match|undecided|confirmed|not spending)\b/i.test(text);
}
