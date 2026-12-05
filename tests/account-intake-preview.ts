import './a55-experience-preview';
if (!import.meta.env.DEV) throw Error('Development only');

type FixtureRead = (owner: string, body: Record<string, unknown>) => object | undefined;
const host = window as unknown as { syntheticReceiptNavigation: FixtureRead };
const previous = host.syntheticReceiptNavigation;
host.syntheticReceiptNavigation = (owner, body) => {
  const initial = { schemaVersion: 1, revision: 0, status: 'not_started', answers: {
    goal: null, dietaryPreferences: [], foodsToAvoid: [], coachingStyle: null,
  } };
  const key = 'synthetic-intake-server:' + owner;
  const read = () => JSON.parse(localStorage.getItem(key) || 'null') || initial;
  if (body.action === 'intake_get') return { intake: read(), history: [] };
  if (body.action === 'intake_save') {
    const current = read();
    if (body.expectedRevision !== current.revision || body.confirmed !== true) throw Error('Unexpected fixture save');
    const intake = { schemaVersion: 1, revision: current.revision + 1, status: body.status, answers: body.answers };
    localStorage.setItem(key, JSON.stringify(intake));
    return { intake, saved: true, replayed: false };
  }
  return previous(owner, body);
};
