// Exercise visible navigation for the current account shell and earlier standalone previews.
const menuSelector = '#cupcake-menu-button';
const settingsSelector = 'details.cc-settings > summary';

function activate(control, keyboard) {
  return keyboard ? control.press('Enter') : control.click();
}

async function openMenuItem(page, trigger, label, keyboard = false) {
  if (await trigger.getAttribute('aria-expanded') !== 'true') await activate(trigger, keyboard);
  const item = page.getByRole('region', { name: 'Cupcake menu', exact: true })
    .getByRole('button', { name: label, exact: true });
  await activate(item, keyboard);
}

export async function openAccountSettings(page, { keyboard = false } = {}) {
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  if (await dialog.isVisible()) return dialog;
  const menu = page.locator(menuSelector);
  const legacy = page.locator(settingsSelector);
  await page.locator(menuSelector + ':visible, ' + settingsSelector + ':visible').first().waitFor();
  if (await menu.isVisible()) await openMenuItem(page, menu, 'Settings', keyboard);
  else await activate(legacy, keyboard);
  await dialog.waitFor();
  return dialog;
}

export async function openAccountLibrary(page) {
  const menu = page.locator(menuSelector);
  const library = page.locator('nav.cc-nav').getByRole('button', { name: 'Library', exact: true });
  await menu.or(library).first().waitFor();
  if (await menu.isVisible()) await openMenuItem(page, menu, 'Library');
  else await library.click();
}

export function openAccountChat(page) {
  return openMenuItem(page, page.locator(menuSelector), 'Text chat');
}

export async function openCustomizeToday(page) {
  await openMenuItem(page, page.locator(menuSelector), 'Customize Today');
  const controls = page.getByRole('group', { name: 'Customize Today', exact: true });
  await controls.waitFor();
  return controls;
}
