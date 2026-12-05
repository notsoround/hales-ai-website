import './a55-experience-preview';
if (!import.meta.env.DEV) throw Error('Development only');

type FixtureRead = (owner: string, body: Record<string, unknown>) => object | undefined;
const host = window as unknown as { syntheticReceiptNavigation: FixtureRead };
const previous = host.syntheticReceiptNavigation;
const profiles = new Map<string, {schemaVersion: number; revision: number; status: unknown; answers: unknown}>();
host.syntheticReceiptNavigation = (owner, body) => {
  const initial = { schemaVersion: 1, revision: 0, status: 'not_started', answers: {
    goal: null, dietaryPreferences: [], foodsToAvoid: [], coachingStyle: null,
  } };
  if (body.action === 'intake_get') return { intake: profiles.get(owner) || initial, history: [] };
  if (body.action === 'intake_save') {
    const current = profiles.get(owner) || initial;
    if (body.expectedRevision !== current.revision || body.confirmed !== true) throw Error('Unexpected fixture save');
    const intake = { schemaVersion: 1, revision: current.revision + 1, status: body.status, answers: body.answers };
    profiles.set(owner, intake);
    return { intake, saved: true, replayed: false };
  }
  return previous(owner, body);
};
