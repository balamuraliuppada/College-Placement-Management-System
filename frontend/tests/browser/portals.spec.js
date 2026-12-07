import { expect, test } from '@playwright/test';

const users = [
  ['admin', 'Administration', 'Students', 'students'],
  ['officer', 'Placement office', 'Companies', 'companies'],
  ['student', 'Student portal', 'Opportunities', 'opportunities'],
];

async function fillCredentials(page, account) {
  const email = account === 'student' ? 'student@placement-demo.example.test' : account + '@cpms.in';
  await page.getByLabel(/Email/).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(process.env.DEMO_SEED_PASSWORD);
}

for (const [account, navigation, item, section] of users) {
  test(account + ' can navigate, restore session and sign out', async ({ page }) => {
    const root = '/' + account;
    await page.goto('/login' + root);
    await fillCredentials(page, account);
    const login = page.waitForResponse(response => response.url().endsWith('/api/v1/auth/login'));
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    expect((await login).status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(root + '$'));
    const menu = page.getByRole('navigation', { name: navigation, exact: true });
    if (account === 'student') {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('button', { name: 'Open navigation' }).click();
    }
    await menu.getByRole('link', { name: item }).click();
    await expect(page).toHaveURL(new RegExp(root + '/' + section + '$'));
    await expect(page.getByRole('heading', { level: 1, name: item })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: /Overview|Dashboard|Welcome back/ })).toBeVisible();
    await page.goForward();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: item })).toBeVisible();
    await page.getByRole('button', { name: 'Dark mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', 'dark');
    await page.locator('.profile-menu summary').click();
    const logout = page.waitForResponse(response => response.url().endsWith('/api/v1/auth/logout'));
    await page.getByRole('button', { name: 'Sign out' }).click();
    expect((await logout).status()).toBe(200);
    await page.goto(root + '/' + section);
    await expect(page).toHaveURL(new RegExp('/login' + root + '$'));
  });
}

test('mobile public navigation opens the portal selector', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle public navigation' }).click();
  await page.getByRole('navigation', { name: 'Public website' }).getByRole('link', { name: 'Placement Statistics' }).click();
  await expect(page.getByRole('heading', { name: 'Placement statistics' })).toBeVisible();
  await page.locator('.public-nav').getByRole('link', { name: 'Login' }).click();
  await expect(page.getByRole('heading', { name: 'Choose your portal' })).toBeVisible();
});

test('the API rejects correct credentials at a mismatched portal', async ({ page }) => {
  await page.goto('/login/admin');
  await fillCredentials(page, 'student');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('different portal');
  await page.goto('/student');
  await expect(page).toHaveURL(/\/login\/student$/);
});

test('an administrator-created student accepts an officer-published offer', async ({ browser, page: student }) => {
  test.setTimeout(240000);
  const suffix = Date.now().toString(36);
  const email = 'browser-student-' + suffix + '@example.test';
  const name = 'Browser Student ' + suffix;
  const roll = 'BROWSER-' + suffix.toUpperCase();
  const job = 'Browser Workflow ' + suffix;
  const round = 'Technical interview';
  const password = process.env.DEMO_SEED_PASSWORD;
  const administrator = await browser.newPage({ baseURL: test.info().project.use.baseURL });
  const officer = await browser.newPage({ baseURL: test.info().project.use.baseURL });
  const signIn = async (page, slug, accountEmail) => {
    await page.goto('/login/' + slug);
    await page.getByLabel('Email').fill(accountEmail);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(new RegExp('/' + slug + '$'));
  };
  const record = (page, text) => page.locator('article').filter({ hasText: text });
  const acceptBrowserDialog = page => page.once('dialog', dialog => dialog.accept());
  const date = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 16);

  try {
    await signIn(administrator, 'admin', 'admin@cpms.in');
    await administrator.goto('/admin/students');
    await administrator.getByRole('button', { name: 'Add record' }).click();
    await administrator.getByLabel('Name', {exact: true}).fill(name);
    await administrator.getByLabel('Email').fill(email);
    await administrator.getByLabel('Password').fill(password);
    await administrator.getByRole('button', {name:'Save changes'}).click();
    await expect(administrator.getByText(email)).toBeVisible();
    await signIn(student, 'student', email);
    await student.goto('/student/profile');
    await student.getByLabel('Roll number').fill(roll);
    await student.getByLabel('Phone').fill('9999999999');
    await student.getByLabel('Department', { exact: true }).selectOption({ index: 1 });
    await student.getByLabel('Academic batch').selectOption({ index: 1 });
    for (const [label, value] of [['B.Tech CGPA', '8'], ['Active backlogs', '0'],
      ['SSC percentage', '85'], ['Intermediate or diploma percentage', '82']]) {
      await student.getByLabel(label).fill(value);
    }
    await student.getByRole('button', { name: 'Save profile' }).click();
    await expect(student.getByText('Pending', { exact: true })).toBeVisible();

    await signIn(officer, 'officer', 'officer@cpms.in');
    await officer.goto('/officer/students');
    await officer.getByLabel('Search records').fill(roll);
    await officer.getByRole('button', { name: 'Search', exact: true }).click();
    await record(officer, roll).getByRole('button', { name: 'Review' }).click();
    await officer.getByLabel('Decision', { exact: true }).selectOption('VERIFIED');
    await officer.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(record(officer, roll)).toContainText('VERIFIED');

    await officer.goto('/officer/drives');
    await officer.getByRole('button', { name: 'Add record' }).click();
    await officer.getByLabel('Company', { exact: true }).selectOption({ index: 1 });
    await officer.getByLabel('Employment', { exact: true }).selectOption('FULL_TIME');
    for (const [label, value] of [['Job title', job], ['Job description', 'Isolated placement browser workflow fixture.'],
      ['Location', 'Campus'], ['Salary in INR LPA', '8'], ['Vacancies', '2'], ['Minimum CGPA', '0'],
      ['Maximum backlogs', '10'], ['Minimum SSC percentage', '0'], ['Minimum intermediate percentage', '0'],
      ['Selection rounds, comma-separated', round], ['Opens at', date(-1)], ['Deadline', date(5)], ['Drive date', date(7)]]) {
      await officer.getByLabel(label, { exact: true }).fill(value);
    }
    await officer.getByRole('button', { name: 'Save', exact: true }).click();
    await officer.goto('/officer/drives');
    await officer.getByLabel('Search records').fill(job);
    await officer.getByRole('button', { name: 'Search', exact: true }).click();
    await record(officer, job).getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(record(officer, job)).toContainText('PUBLISHED');

    await student.goto('/student/notifications');
    await expect(student.locator('article').filter({ hasText: job }).getByText('New placement drive', { exact: true })).toBeVisible();
    await student.goto('/student/opportunities');
    await student.getByLabel('Search opportunities').fill(job);
    await student.getByRole('button', { name: 'Search', exact: true }).click();
    await record(student, job).getByRole('button', { name: 'Apply' }).click();
    await expect(student.getByText('Application submitted.')).toBeVisible();

    await officer.goto('/officer/applications');
    acceptBrowserDialog(officer);
    await record(officer, roll).getByRole('button', { name: 'Shortlist' }).click();
    await record(officer, roll).getByRole('button', { name: 'Schedule interview' }).click();
    await officer.getByLabel('Selection round').selectOption(round);
    await officer.getByLabel('Start time').fill(date(2));
    await officer.getByLabel('Location or meeting details').fill('Placement cell');
    await officer.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(record(officer, roll)).toContainText(round);
    acceptBrowserDialog(officer);
    await record(officer, roll).getByRole('button', { name: 'Mark selected' }).click();
    await record(officer, roll).getByRole('button', { name: 'Publish offer' }).click();
    await expect(record(officer, roll)).toContainText('SELECTED');

    await student.goto('/student/offers');
    await record(student, job).getByRole('button', { name: 'Accept offer' }).click();
    await student.getByRole('dialog').getByRole('button', { name: 'Accept offer' }).click();
    await expect(record(student, job)).toContainText('Accepted');
  } finally {
    await Promise.all([administrator.close(), officer.close()]);
  }
});
