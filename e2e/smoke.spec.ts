import { addNote, expect, noteItem, test } from './fixtures';

// The post-deploy smoke (@smoke): Nexa runs these against environment_url after a deploy, and so does deploy/smoke.sh.

test('health reports ok (and the expected commit)', { tag: '@smoke' }, async ({ request }) => {
  const res = await request.get('/health');
  expect(res.status()).toBe(200);
  const health = (await res.json()) as { status: string; commit: string };
  expect(health.status).toBe('ok');
  if (process.env.EXPECT_COMMIT) expect(health.commit).toBe(process.env.EXPECT_COMMIT);
});

test('add, complete, filter and delete a note', { tag: '@smoke' }, async ({ page, unique }) => {
  const title = unique('smoke');
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Pulse Notes' })).toBeVisible();
  await addNote(page, title);

  await page.getByRole('checkbox', { name: `Mark "${title}" as done` }).click();
  // the label flips to "as open" once the API confirmed the toggle
  const done = page.getByRole('checkbox', { name: `Mark "${title}" as open` });
  await expect(done).toBeChecked();

  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(done).toBeVisible();

  await page.getByRole('button', { name: `Delete "${title}"` }).click();
  await expect(noteItem(page, title)).toHaveCount(0);
});
