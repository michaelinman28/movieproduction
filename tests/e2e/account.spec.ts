import { test, expect, createPerson, createProduction, mailTo, uniqueEmail, PASSWORD, press } from './support';

test('ACCT-01 Create an account, confirm the email and land on the welcome page', { tag: '@phone' }, async ({ page }) => {
  const email = uniqueEmail('Nora New');
  await page.goto('/');
  await page.getByRole('button', { name: 'New here? Create an account' }).click();
  await page.getByLabel('Full name').fill('Nora New');
  await page.getByLabel('Phone number').fill('4045550123');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
  await press(page, 'Create account');
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  const [mail] = await mailTo(email);
  await page.goto(mail.link);
  await expect(page.getByRole('heading', { name: 'Welcome to Movie Production' })).toBeVisible();
  await page.goto('/profile');
  await expect(page.getByLabel('Phone', { exact: false }).first()).toHaveValue('404-555-0123');
});

test('ACCT-02 Sign in and sign out', { tag: '@phone' }, async ({ page }) => {
  const { admin, project } = await createProduction();
  await page.goto('/');
  await page.getByLabel('Email').fill(admin.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
  await expect(page.getByText(project)).toBeVisible();

  await page.getByRole('button', { name: /Your account/ }).click();
  await page.getByRole('button', { name: 'Sign out' }).or(page.getByRole('menuitem', { name: 'Sign out' })).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('ACCT-03 A wrong password is refused', async ({ page }) => {
  const person = await createPerson('Wes Wrong');
  await page.goto('/');
  await page.getByLabel('Email').fill(person.email);
  await page.getByRole('textbox', { name: 'Password' }).fill('not the password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('p.error')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('ACCT-04 Reset a forgotten password', async ({ page }) => {
  const person = await createPerson('Fran Forgot');
  await page.goto('/');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill(person.email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText('we sent a link to choose a new password')).toBeVisible();

  const [mail] = await mailTo(person.email);
  await page.goto(mail.link);
  const boxes = page.locator('input[type="password"]');
  await expect(boxes.first()).toBeVisible();
  for (let i = 0; i < await boxes.count(); i++) await boxes.nth(i).fill('brand new pass 2');
  await page.locator('form button[type="submit"]').click();
  await expect(page.getByRole('heading', { name: 'Welcome to Movie Production' })).toBeVisible();

  await page.getByRole('button', { name: /Your account/ }).click();
  await page.getByRole('button', { name: 'Sign out' }).or(page.getByRole('menuitem', { name: 'Sign out' })).click();
  await page.getByLabel('Email').fill(person.email);
  await page.getByRole('textbox', { name: 'Password' }).fill('brand new pass 2');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to Movie Production' })).toBeVisible();
});

test('ACCT-05 A page that needs sign-in shows Sign in to someone signed out', async ({ page }) => {
  const { url, project } = await createProduction();
  await page.goto(`${url}/tasks`);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText(project)).toHaveCount(0);
});
