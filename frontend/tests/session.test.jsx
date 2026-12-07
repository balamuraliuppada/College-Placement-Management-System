import React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../src/main.jsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
function renderPage(path) {
  render(<MemoryRouter initialEntries={[path]}><App/></MemoryRouter>);
}

test('a signed-out visit to a private portal returns to sign-in', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ message: 'Sign in' }, 401)));
  renderPage('/admin/users');
  expect(await screen.findByRole('heading', { name: 'Administrator sign in' })).toBeTruthy();
});

test('invalid login displays the API message', async () => {
  const fetch = vi.fn().mockImplementation(async () => json({ message: 'Invalid email or password' }, 401));
  vi.stubGlobal('fetch', fetch);
  renderPage('/login/student');
  await screen.findByRole('heading', { name: 'Student sign in' });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'student@example.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'incorrect-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Invalid email or password');
  expect(fetch.mock.calls.at(-1)[0]).toBe('/api/v1/auth/login');
});

test('registration opens a shareable form and theme persists', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({}, 401)));
  renderPage('/login/student');
  fireEvent.click(await screen.findByRole('link', { name: 'Register as a student' }));
  expect(await screen.findByRole('heading', { name: 'Student registration' })).toBeTruthy();
  expect(screen.getByLabelText('Full name')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Dark mode' }));
  await waitFor(() => expect(localStorage.getItem('placement-theme')).toBe('dark'));
});

test('student opportunity buttons reflect backend eligibility and submit only the eligible drive', async () => {
  const session = { user: { _id: 'student', role: 'STUDENT', name: 'Example Student' }, accessToken: 'test-access' };
  const overview = { complete: 75, verification: 'VERIFIED', eligible: 1, groups: [], unread: 0,
    accepted: false, upcoming: [], upcomingDrives: [], announcements: [] };
  const drive = {
    company: { name: 'Example Company' }, location: 'Pune', employmentType: 'FULL_TIME', salaryLpa: 8,
    deadline: '2030-01-01T00:00:00Z', description: 'Example description',
    departments: [], batches: [], skills: [], rounds: [], minCgpa: 7, maxBacklogs: 0, minSsc: 60, minIntermediate: 60,
  };
  const fetch = vi.fn(async url => {
    if (url.endsWith('/auth/refresh')) return json({ data: session });
    if (url.includes('/student/dashboard')) return json({ data: overview });
    if (url.includes('/student/opportunities')) return json({ data: { records: [
      { ...drive, _id: 'ineligible', title: 'Senior trainee', eligibility: { status: 'NOT_ELIGIBLE', reasons: ['CGPA is below the minimum'] } },
      { ...drive, _id: 'eligible', title: 'Junior trainee', eligibility: { status: 'ELIGIBLE', reasons: [] } },
    ] } });
    if (url.endsWith('/recruitment/drives/eligible/apply')) return json({ data: {} }, 201);
    return json({ message: 'Unexpected request' }, 404);
  });
  vi.stubGlobal('fetch', fetch);
  renderPage('/student');
  fireEvent.click(await screen.findByRole('link', { name: 'Opportunities' }));
  expect(await screen.findByText('CGPA is below the minimum')).toBeTruthy();
  const [blocked, allowed] = screen.getAllByRole('button', { name: 'Apply', exact: true });
  expect(blocked.disabled).toBe(true);
  expect(allowed.disabled).toBe(false);
  fireEvent.click(allowed);
  expect(await screen.findByText('Application submitted.')).toBeTruthy();
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/recruitment/drives/eligible/apply'))).toBe(true);
});

test('unknown URLs show a page-not-found screen with a working home link', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => json({}, 401)));
  renderPage('/unrecognized');
  expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Go to placement home' }).getAttribute('href')).toBe('/home');
});

test('the homepage opens dedicated role selection even when statistics are unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('Proxy unavailable', { status: 502 })));
  renderPage('/');
  expect(await screen.findByRole('heading', { name: 'College Placement Cell' })).toBeTruthy();
  expect((await screen.findByRole('alert')).textContent).toContain('Placement information could not be loaded');
  fireEvent.click(screen.getAllByRole('link', { name: 'Portal Login' })[0]);
  expect(await screen.findByRole('heading', { name: 'Choose your portal' })).toBeTruthy();
  fireEvent.click(screen.getByRole('link', { name: /Placement Officer/ }));
  expect(await screen.findByRole('heading', { name: 'Placement Officer sign in' })).toBeTruthy();
});

test('a mismatched role never opens a dashboard, even with a legacy login response', async () => {
  const fetch = vi.fn(async url => {
    if (url.endsWith('/auth/login')) return json({ data: { user: { role: 'RECRUITER' }, accessToken: 'wrong-role' } });
    if (url.endsWith('/auth/logout')) return json({ data: {} });
    return json({}, 401);
  });
  vi.stubGlobal('fetch', fetch);
  renderPage('/login/student');
  await screen.findByRole('heading', { name: 'Student sign in' });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'recruiter@example.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'account-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect((await screen.findByRole('alert')).textContent).toContain('different portal');
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/auth/logout'))).toBe(true);
  expect(screen.queryByRole('navigation', { name: 'Recruiter portal' })).toBeNull();
});
