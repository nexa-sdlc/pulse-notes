import { test as base, expect, type Page } from '@playwright/test';

interface Fixtures {
  /** A title unique to this test run; every note whose title starts with it is deleted after the test. */
  unique: (label: string) => string;
}

export const test = base.extend<Fixtures>({
  unique: async ({ request }, use, info) => {
    const prefix = `e2e ${info.workerIndex}-${Date.now().toString(36)}`;
    await use((label) => `${prefix} ${label}`);
    const res = await request.get('/api/notes');
    if (!res.ok()) return;
    for (const n of (await res.json()) as { id: string; title: string }[]) {
      if (n.title.startsWith(prefix)) await request.delete(`/api/notes/${n.id}`);
    }
  },
});

export { expect };

/** Adds a note through the UI and waits until it is listed. */
export async function addNote(page: Page, title: string, details = ''): Promise<void> {
  const form = page.getByRole('form', { name: 'New note' });
  await form.getByLabel('Title').fill(title);
  if (details) await form.getByLabel('Details (optional)').fill(details);
  await form.getByRole('button', { name: 'Add note' }).click();
  await expect(noteItem(page, title)).toBeVisible();
}

/** The list item of a note, found by its exact title. */
export const noteItem = (page: Page, title: string) =>
  page.getByRole('listitem').filter({ has: page.getByText(title, { exact: true }) });
