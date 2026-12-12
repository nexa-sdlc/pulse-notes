import { addNote, expect, noteItem, test } from './fixtures';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveCount(0); // "Loading notes…" is gone
});

test('a note keeps its details and survives a reload', async ({ page, unique }) => {
  const title = unique('persist');
  await addNote(page, title, 'stored in Postgres');
  await page.reload();
  await expect(noteItem(page, title)).toContainText('stored in Postgres');
});

test('edit a note and save', async ({ page, unique }) => {
  const title = unique('before');
  const renamed = unique('after');
  await addNote(page, title);
  await page.getByRole('button', { name: `Edit "${title}"` }).click();
  const item = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Save' }) });
  await item.getByLabel('Title').fill(renamed);
  await item.getByLabel('Details').fill('edited');
  await item.getByRole('button', { name: 'Save' }).click();
  await expect(noteItem(page, renamed)).toContainText('edited');
  await page.reload();
  await expect(noteItem(page, renamed)).toBeVisible();
  await expect(noteItem(page, title)).toHaveCount(0);
});

test('cancel an edit keeps the note as it was', async ({ page, unique }) => {
  const title = unique('keep');
  await addNote(page, title);
  await page.getByRole('button', { name: `Edit "${title}"` }).click();
  const item = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Cancel' }) });
  await item.getByLabel('Title').fill('should not be saved');
  await item.getByRole('button', { name: 'Cancel' }).click();
  await expect(noteItem(page, title)).toBeVisible();
  await page.reload();
  await expect(noteItem(page, title)).toBeVisible();
});

test('filters show open and done notes', async ({ page, unique }) => {
  const open = unique('open one');
  const done = unique('done one');
  await addNote(page, open);
  await addNote(page, done);
  await page.getByRole('checkbox', { name: `Mark "${done}" as done` }).click();
  await expect(page.getByRole('checkbox', { name: `Mark "${done}" as open` })).toBeChecked();

  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Open', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(noteItem(page, open)).toBeVisible();
  await expect(noteItem(page, done)).toHaveCount(0);

  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(noteItem(page, done)).toBeVisible();
  await expect(noteItem(page, open)).toHaveCount(0);

  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(noteItem(page, open)).toBeVisible();
  await expect(noteItem(page, done)).toBeVisible();
});

test('Add note is disabled for a blank title', async ({ page }) => {
  const form = page.getByRole('form', { name: 'New note' });
  await form.getByLabel('Title').fill('   ');
  await expect(form.getByRole('button', { name: 'Add note' })).toBeDisabled();
});

test('a failed load shows an error and Retry recovers', async ({ page }) => {
  let failed = false;
  await page.route('**/api/notes', async (route) => {
    if (!failed && route.request().method() === 'GET') {
      failed = true;
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"internal_error"}' });
    } else {
      await route.fallback();
    }
  });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Request failed (500)');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
