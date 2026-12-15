import assert from 'node:assert/strict';
import { dailyGoalReply } from './daily-goal-fixture.mjs';

// Independent devices share only the simulated account server supplied by the test runner.
export async function checkDailyGoalDevices(open) {
  const records = new Map();
  const storage = { getItem: key => records.get(key), setItem: (key, value) => records.set(key, value) };
  const writes = [];
  let rejectSave = false;
  const serve = (owner, body) => {
    assert.equal('ownerId' in body || 'account_id' in body, false);
    if (body.action === 'daily_commitment_save') {
      writes.push({ owner, ...body });
      assert.match(body.requestId, /^[0-9a-f-]{36}$/);
      if (rejectSave) return { status: 503, value: { error: 'synthetic_network_failure' } };
    }
    return dailyGoalReply(storage, owner, body);
  };
  const day = '2026-12-05';
  const legacy = 'cc-noir-commitment-v1';
  const keyFor = owner => 'cupcake-account-v1:acc_synthetic_' + owner + ':' + legacy;
  const migrated = 'Walk after lunch';
  const phone = await open({ goalServer: serve, goalSeed: {
    [keyFor('a')]: JSON.stringify({ day, text: migrated, done: true }), [legacy]: JSON.stringify({ day, text: 'Unscoped secret' }),
    [keyFor('b')]: JSON.stringify({ day, text: 'Other owner private text' }),
  } });
  const desktop = await open({ width: 1280, goalServer: serve });
  const other = await open({ goalServer: serve, query: '&syntheticOwner=B', goalSeed: {
    [keyFor('a')]: JSON.stringify({ day, text: 'Wrong user legacy' }),
    [keyFor('b')]: JSON.stringify({ day: '2026-12-04', text: 'Yesterday B' }),
  } });
  const goal = (page, text) => page.locator('.nx-commit-label').filter({ hasText: text });
  const bell = page => page.getByRole('button', { name: /^Notifications and recap/ });
  const panel = page => page.getByRole('dialog', { name: 'Notifications and recap' });
  const edit = page => page.getByRole('button', { name: 'Edit today’s commitment' });
  const draft = page => page.getByRole('textbox', { name: 'Custom commitment for today' });
  const save = page => page.locator('.nx-commit-form').getByRole('button', { name: 'Save', exact: true });
  const reloadGoal = page => page.evaluate(() => window.dispatchEvent(new Event('focus')));
  try {
    await goal(phone.page, migrated).waitFor();
    await reloadGoal(desktop.page);
    await goal(desktop.page, migrated).waitFor();
    await other.page.getByRole('button', { name: 'Pick a goal for today', exact:true }).waitFor();
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0].commitment, { text: migrated, done: false });
    assert.equal(await phone.page.evaluate(key => localStorage.getItem(key), keyFor('a')), null);
    assert.equal(await other.page.getByText(migrated, { exact: true }).count(), 0);
    assert.equal(await desktop.page.evaluate(() => Object.values(localStorage).some(x => String(x).includes('Walk after lunch'))), false);

    await edit(desktop.page).click();
    await draft(desktop.page).fill('Draft from computer');
    await edit(phone.page).click();
    await phone.page.getByRole('button', { name: 'Clear commitment' }).click();
    await phone.page.getByRole('button', { name: 'Pick a goal for today', exact:true }).waitFor();
    await save(desktop.page).click();
    await desktop.page.getByText('Your goal changed elsewhere. Review it before saving again.').waitFor();
    assert.equal(await draft(desktop.page).inputValue(), 'Draft from computer');

    await bell(phone.page).click();
    await panel(phone.page).getByRole('button', { name: 'Ready to pick a goal for today?' }).click();
    const picker = panel(phone.page).getByRole('region', { name: 'Pick today’s goal' });
    await picker.getByRole('textbox').fill('Stretch before bed');
    await phone.context.setOffline(true);
    const preOffline = writes.length;
    await picker.getByRole('button', { name: 'Save', exact: true }).click();
    await panel(phone.page).getByText('You’re offline. Reconnect to save your goal.').waitFor();
    assert.equal(writes.length, preOffline);
    await phone.context.setOffline(false);
    rejectSave = true;
    await picker.getByRole('button', { name: 'Save', exact: true }).click();
    await panel(phone.page).getByText('Couldn’t confirm the save. Check your connection and try again.').waitFor();
    assert.equal(await picker.getByRole('textbox').inputValue(), 'Stretch before bed');
    const first = writes.at(-1);
    rejectSave = false;
    await picker.getByRole('button', { name: 'Save', exact: true }).click();
    await panel(phone.page).getByText('Today’s goal · Stretch before bed', { exact: true }).waitFor();
    assert.equal(writes.at(-1).requestId, first.requestId);
    await reloadGoal(desktop.page);
    await goal(desktop.page, 'Stretch before bed').waitFor();
    await desktop.page.getByRole('button', { name: 'Mark "Stretch before bed" done' }).click();
    await phone.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await phone.page.getByRole('button', { name: 'Mark "Stretch before bed" not done' }).waitFor();
    assert.equal(await other.page.getByText('Stretch before bed', { exact: true }).count(), 0);

    await panel(phone.page).getByRole('button', { name: 'Close notifications' }).click();
    await edit(phone.page).click();
    await phone.page.getByRole('button', { name: 'Clear commitment' }).click();
    await phone.page.getByRole('button', { name: 'Pick a goal for today', exact:true }).waitFor();
    const count = writes.length;
    await phone.page.reload(); // Re-seeds the same legacy text. The server tombstone wins.
    await bell(phone.page).click();
    await panel(phone.page).getByRole('button', { name: 'Ready to pick a goal for today?' }).waitFor();
    assert.equal(writes.length, count);
    assert.equal(await phone.page.getByText(migrated, { exact: true }).count(), 0);
  } finally {
    await Promise.all([phone.context.close(), desktop.context.close(), other.context.close()]);
  }
}
