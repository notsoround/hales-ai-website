import type { FoodMeal } from './DashboardView';

export type PortionRow = { id:string; name:string; calories:number; suggested:number|null };
export type PortionChoice = { id:string; fraction:number };
export type PortionDraft = { id:string; fraction:number|null };

export const choices = [
  [0, 'None', 'None'], [.25, '¼', 'Quarter'], [.5, 'Half', 'Half'],
  [.75, '¾', 'Three quarters'], [1, 'All', 'All'],
] as const;
const supported = (value:unknown) => choices.some(([fraction]) => value === fraction);
function distinctIds(value:unknown):value is {id:string}[] {
  return Array.isArray(value) && value.length>0 && value.length<=12 &&
    value.every(item=>typeof item?.id==='string' && item.id.length>0) &&
    new Set(value.map(item=>item.id)).size===value.length;
}
export function isPortionDraft(value:unknown):value is PortionDraft[] {
  return distinctIds(value) && value.every(item=>'fraction' in item && (item.fraction===null || supported(item.fraction)));
}
export function completePortions(value:unknown):value is PortionChoice[] {
  return isPortionDraft(value) && value.every(item=>item.fraction!==null) && value.some(item=>!!item.fraction);
}
export function validPortionRows(rows:PortionRow[]|undefined):rows is PortionRow[] {
  return distinctIds(rows) && rows.every(row=>typeof row.name==='string' && row.name.trim() &&
    Number.isFinite(row.calories) && row.calories>=0 && (row.suggested===null || supported(row.suggested)));
}
export function samePortionItems(expected:FoodMeal['items'],actual:FoodMeal['items']) {
  return distinctIds(expected) && distinctIds(actual) && expected.length===actual.length &&
    expected.every(item=>Number.isFinite(item.nutrition?.calories) && actual.some(other=>
      item.id===other.id && item.nutrition?.calories===other.nutrition?.calories));
}

export type Change = {id:string;name:string;fraction:number;reason?:string;includedInBundle?:boolean};
export type Proposal = {
  mealId:string; sourceRevision:string; summary:string; needsClarification:boolean; clarification?:string|null;
  total?:Record<string,number|null>; totalIsPartial?:boolean;
  changes?:Change[];
  portionReview?:PortionRow[];
  portionOnly?:boolean;
  items?:NonNullable<FoodMeal['items']>;
};
export type Result = { request:{request_id:string;status:'queued'|'running'|'completed'|'failed'|'uncertain';error?:string}; proposal?:Proposal };
// A portion request must return precisely those rows and fractions. Never let
// a cached general estimate be applied in place of a reviewed selection.
export function matchesPortions(proposal:Proposal, portions:PortionChoice[]) {
  return proposal.portionOnly===true && proposal.needsClarification===false &&
    proposal.changes?.length===portions.length && proposal.items?.length===portions.length &&
    Number.isFinite(proposal.total?.calories) && portions.every(({id,fraction})=>
      proposal.changes?.some(change=>change.id===id && change.fraction===fraction) &&
      proposal.items?.some(item=>item.id===id && Number.isFinite(item.nutrition?.calories)));
}
