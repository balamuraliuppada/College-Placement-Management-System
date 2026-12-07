import { ReportChart } from './ReportChart.jsx';
import { DashboardLayout, sectionPath } from './DashboardLayout.jsx';
import { AuthLayout, LoginForm, PortalSelection } from './AuthPages.jsx';
import { Loading, portals } from './PlacementUI.jsx';
import { isPublicSitePath, PublicSite } from './PublicSite.jsx';
import { BrowserRouter, Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { RecruiterPortal, recruiterPages } from './RecruiterPortal.jsx';
import { StudentPortal, studentPages } from './StudentPortal.jsx';
import { OfficerPortal, officerPages } from './OfficerPortal.jsx';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap.min.css';
import './portal.css';

const roles = ['PLACEMENT_OFFICER', 'STUDENT', 'RECRUITER'];
const label = value => value.toLowerCase().replaceAll('_', ' ').replace(/^./, first => first.toUpperCase());
const resources = {
  users: { title: 'Users', fields: [['name', 'Name'], ['email', 'Email', 'email'], ['role', 'Role', 'role'], ['active', 'Active', 'checkbox']] },
  departments: { title: 'Departments', fields: [['name', 'Name'], ['code', 'Department code'], ['archived', 'Archived', 'checkbox']] },
  'academic-batches': { title: 'Academic batches', fields: [['admissionYear', 'Admission year', 'number'], ['graduationYear', 'Graduation year', 'number'], ['active', 'Active', 'checkbox']] },
};
const settingsFields = [['collegeName', 'College name'], ['contactEmail', 'Contact email', 'email'], ['placementPolicy', 'Placement policy', 'textarea'], ['allowMultipleOffers', 'Allow multiple offers', 'checkbox']];

async function request(path, token, method = 'GET', body) {
  const response = await fetch('/api/v1/' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Placement-Request': 'browser', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body),
  }).catch(() => { throw new Error('Connection failed. Check your network and try again.'); });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || !Object.hasOwn(result, 'data')) {
    const fallback = response.status === 401 ? 'Sign in to continue.'
      : response.status === 403 ? 'You do not have permission to perform this action.'
        : 'The server could not complete the request. Please try again.';
    throw Object.assign(new Error(result?.message || fallback), { status: response.status });
  }
  return result.data;
}

function Form({ fields, initial = {}, onSave, button = 'Save changes' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const body = Object.fromEntries(fields.map(([key, , type]) => [
      key, type === 'checkbox' ? values.has(key) : type === 'number' ? Number(values.get(key)) : values.get(key),
    ]));
    setBusy(true);
    setError('');
    try { await onSave(body); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit}>
    <fieldset disabled={busy}>
      {fields.map(([key, title, type = 'text']) => <label className="field" key={key}>
        <span>{title}</span>
        {type === 'checkbox' ? <input className="form-check-input" name={key} type="checkbox" defaultChecked={initial[key] ?? key === 'active'}/>
          : type === 'role' ? <select className="form-select" name={key} defaultValue={initial[key]}>{roles.map(role => <option value={role} key={role}>{label(role)}</option>)}</select>
          : type === 'textarea' ? <textarea className="form-control" name={key} defaultValue={initial[key]} rows="5"/>
          : <input className="form-control" name={key} type={type} defaultValue={initial[key]} required
              min={type === 'number' ? 1900 : undefined} max={type === 'number' ? 2200 : undefined}
              minLength={type === 'password' && button !== 'Sign in' ? 10 : undefined}/>}
      </label>)}
      {error && <p role="alert" className="text-danger">{error}</p>}
      <button className="btn btn-primary">{busy ? 'Working…' : button}</button>
    </fieldset>
  </form>;
}

function Activity({ records }) {
  if (!records.length) return <p className="text-secondary">No activity recorded.</p>;
  return <ul className="list-group list-group-flush">{records.map(record => <li className="list-group-item px-0" key={record._id}>
    <strong>{record.action}</strong>
    <div className="text-secondary small">{record.actorEmail} · {new Date(record.createdAt).toLocaleString()}</div>
  </li>)}</ul>;
}

const pages = { dashboard: 'Overview', users: 'Users', departments: 'Departments',
  'academic-batches': 'Academic batches', settings: 'Settings', 'audit-logs': 'Audit history', profile: 'My profile' };

function Portal({ session, signOut, updateUser, section }) {
  const [data, setData] = useState();
  const [error, setError] = useState('');
  const [editor, setEditor] = useState(null);
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const token = session.accessToken;
  const resource = resources[section];

  useEffect(() => {
    let current = true;
    if (section === 'profile') {
      setData(session.user);
      return;
    }
    setData(undefined);
    setError('');
    const suffix = section === 'users' || section === 'audit-logs' ? '?' + new URLSearchParams({ page, ...(section === 'users' && filters) }) : '';
    request('admin/' + section + suffix, token).then(result => {
      if (current) setData(result);
    }).catch(err => {
      if (!current) return;
      if (err.status === 401) signOut();
      else setError(err.message);
    });
    return () => { current = false; };
  }, [section, page, filters, revision, token, session.user, signOut]);

  async function save(body) {
    if (section === 'profile') updateUser(await request('admin/profile', token, 'PATCH', body));
    else if (section === 'settings') await request('admin/settings', token, 'PUT', body);
    else if (editor.reset) await request('admin/users/' + editor.record._id + '/password', token, 'POST', body);
    else {
      const id = editor.record?._id;
      await request('admin/' + section + (id ? '/' + id : ''), token, id ? section === 'users' ? 'PATCH' : 'PUT' : 'POST', body);
    }
    setEditor(null);
    refresh(value => value + 1);
  }

  const records = data?.records ?? (Array.isArray(data) ? data : []);
  const tableFields = resource?.fields ?? [];
  const editFields = editor?.reset ? [['password', 'New password', 'password']]
    : section === 'users' && editor && !editor.record
      ? [...tableFields.filter(([key]) => key !== 'active'), ['password', 'Password', 'password']]
      : tableFields;
  const cards = data?.groups ? [
    ['Registered users', data.groups.reduce((sum, group) => sum + group.count, 0)],
    ['Active accounts', data.groups.reduce((sum, group) => sum + group.active, 0)],
    ['Departments', data.departments], ['Academic batches', data.academicBatches],
    ['Active companies', data.activeCompanies], ['Open drives', data.activeDrives], ['Students with accepted offers', data.acceptedOffers],
    ['Verified student selection rate', data.selectionRate === null ? 'Unavailable' : data.selectionRate.toFixed(1) + '%'],
    ...roles.map(role => [label(role) + ' accounts', data.groups.find(group => group._id === role)?.count ?? 0]),
  ] : [];
  return <>
        <div className="section-heading"><h1>{pages[section]}</h1>{resource && <button className="btn btn-primary" onClick={() => setEditor({})}>Add record</button>}</div>
        {error ? <p role="alert" className="text-danger">{error}</p> : data === undefined && <Loading/>}
        {editor && <section className="panel">
          <div className="section-heading"><h2>{editor.reset ? 'Reset password' : editor.record ? 'Edit record' : 'New record'}</h2>
            <button className="btn btn-outline-secondary btn-sm" onClick={() => setEditor(null)}>Cancel</button></div>
          <Form key={(editor.record?._id ?? 'new') + Boolean(editor.reset)} fields={editFields} initial={editor.reset ? {} : editor.record} onSave={save}/>
        </section>}
        {section === 'dashboard' && data && <>
          <div className="metrics">{cards.map(([title, value]) => <div className="panel metric" key={title}><span>{title}</span><strong>{value}</strong></div>)}</div>
          <section className="panel"><h2>Accounts by role</h2>
            <ReportChart values={Object.fromEntries(data.groups.map(group => [label(group._id), group.count]))} label="Registered accounts by role"/>
          </section>
          <section className="panel"><h2>Student verification</h2>
            <ReportChart type="doughnut" values={Object.fromEntries(data.reviewGroups.map(group => [label(group._id), group.count]))} label="Student verification status"/>
            {data.reviewGroups.length ? <ul>{data.reviewGroups.map(group => <li key={group._id}>{label(group._id)} · {group.count}</li>)}</ul> : <p>No profiles to review.</p>}
          </section>
          <section className="panel"><h2>Department placements</h2>
            {data.placementGroups.length ? <ul>{data.placementGroups.map(group => <li key={group.name}>{group.name} · {group.selected} of {group.eligible} selected</li>)}</ul> : <p>No verified student profiles.</p>}
          </section>
          <section className="panel"><h2>Recent activity</h2><Activity records={data.recentActivity}/></section>
        </>}
        {section === 'audit-logs' && data && <section className="panel"><Activity records={records}/></section>}
        {section === 'settings' && data !== undefined && <section className="panel"><Form fields={settingsFields} initial={data ?? {}} onSave={save}/></section>}
        {section === 'profile' && data && <section className="panel"><p>{data.email}</p><Form fields={[[ 'name', 'Display name' ]]} initial={data} onSave={save}/></section>}
        {resource && data && <section className="panel">
          {section === 'users' && <form className="search" onSubmit={event => {
            event.preventDefault();
            setPage(1);
            setFilters(Object.fromEntries([...new FormData(event.currentTarget)].filter(([, value]) => value)));
          }}>
            <input className="form-control" name="search" aria-label="Search users" placeholder="Search by name or email"/>
            <select className="form-select" name="role" aria-label="Filter by role">
              <option value="">All roles</option>
              {['ADMIN', ...roles].map(role => <option key={role} value={role}>{label(role)}</option>)}
            </select>
            <select className="form-select" name="active" aria-label="Filter by account status">
              <option value="">All statuses</option><option value="true">Active</option><option value="false">Inactive</option>
            </select>
            <button className="btn btn-outline-primary">Search</button>
          </form>}
          {records.length ? <div className="table-responsive"><table className="table align-middle"><thead><tr>
            {tableFields.map(([key, title]) => <th key={key}>{title}</th>)}<th>Actions</th>
          </tr></thead><tbody>{records.map(record => <tr key={record._id}>
            {tableFields.map(([key,, type]) => <td key={key}>{type === 'checkbox' ? section === 'users'
              ? <span className={'badge ' + (record[key] ? 'text-bg-success' : 'text-bg-secondary')}>{record[key] ? 'Active' : 'Inactive'}</span>
              : record[key] ? 'Yes' : 'No'
              : type === 'role' ? <span className="badge text-primary-emphasis bg-primary-subtle">{label(record[key])}</span> : record[key]}</td>)}
            <td>{record.role !== 'ADMIN' && <>
              <button className="btn btn-link btn-sm" onClick={() => setEditor({ record })}>Edit</button>
              {section === 'users' && <button className="btn btn-link btn-sm" onClick={() => setEditor({ record, reset: true })}>Reset password</button>}
            </>}</td>
          </tr>)}</tbody></table></div> : <p className="text-secondary mb-0">No matching records.</p>}
        </section>}
        {data?.limit && <div className="pagination-controls">
          <button className="btn btn-outline-secondary btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page}</span>
          <button className="btn btn-outline-secondary btn-sm" disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </>;
}

const portalPaths = Object.fromEntries(Object.entries(portals).map(([slug, portal]) => [portal.role, '/' + slug]));

function cookieOperation(action, body) {
  const execute = () => request('auth/' + action, null, 'POST', body);
  return navigator.locks ? navigator.locks.request('placement-session', execute) : execute();
}

export function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const pathname = location.pathname.replace(/\/+$/, '') || '/';
  const [, rootSegment, subpage, extra] = pathname.split('/');
  const loginSlug = rootSegment === 'login' && !extra && Object.hasOwn(portals, subpage) ? subpage : null;
  const privateSlug = Object.hasOwn(portals, rootSegment) ? rootSegment : null;
  const register = pathname === '/register';
  const recovery = pathname === '/forgot-password';
  const [session, setSession] = useState(null);
  const [registered, setRegistered] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('placement-theme') === 'dark' ? 'dark' : 'light');
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('reset'));
  const [restoring, setRestoring] = useState(!resetToken);
  const [logoutError, setLogoutError] = useState('');
  const signOut = React.useCallback(async () => {
    const slug = session?.user.role && portalPaths[session.user.role]?.slice(1);
    setSession(null);
    navigate(slug ? '/login/' + slug : '/login', { replace: true });
    try { await cookieOperation('logout'); setLogoutError(''); }
    catch { setLogoutError('The server could not confirm sign-out. Sign out again to revoke this browser session.'); }
  }, [session?.user.role, navigate]);

  useEffect(() => {
    if (resetToken) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      return;
    }
    let live = true;
    cookieOperation('refresh').then(value => {
      if (live) setSession(value);
    }).catch(() => {}).finally(() => {
      if (live) setRestoring(false);
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!session) return;
    let live = true;
    const timer = setInterval(() => {
      cookieOperation('refresh').then(value => {
        if (live) setSession(value);
      }).catch(err => {
        if (live && err.status === 401) setSession(null);
      });
    }, 13 * 60 * 1000);
    return () => { live = false; clearInterval(timer); };
  }, [session?.accessToken]);

  useEffect(() => {
    document.documentElement.dataset.bsTheme = theme;
    localStorage.setItem('placement-theme', theme);
  }, [theme]);

  const themeControl = <button className="btn btn-sm btn-outline-secondary theme-control"
    onClick={() => setTheme(value => value === 'dark' ? 'light' : 'dark')} aria-pressed={theme === 'dark'}>Dark mode</button>;

  const currentPortal = session && portalPaths[session.user.role];
  if (!resetToken && isPublicSitePath(pathname)) {
    return <PublicSite path={pathname} themeControl={themeControl} request={request}/>;
  }
  if (pathname === '/login' && !resetToken) return <PortalSelection themeControl={themeControl} currentPortal={currentPortal}/>;
  if (restoring && (privateSlug || loginSlug)) return <main className="signin"><Loading label="Restoring your session"/></main>;
  const denied = pathname === '/403' || (session && privateSlug && session.user.role !== portals[privateSlug].role);
  const missing = !resetToken && !privateSlug && !loginSlug && !register && !recovery;
  if (denied || missing || (privateSlug && extra)) return <main className="signin">
    {themeControl}
    <section className="panel">
      <h1>{denied ? 'Access denied' : 'Page not found'}</h1>
      <p>{denied ? 'Your current account cannot open this portal.' : 'The requested page could not be found.'}</p>
      <Link className="btn btn-primary" to={currentPortal || '/home'}>{currentPortal ? 'Go to your portal' : 'Go to placement home'}</Link>
    </section>
  </main>;
  if (privateSlug && !resetToken) {
    if (!currentPortal) return <Navigate replace to={'/login/' + privateSlug} state={{ next: pathname }}/>;
    const workspaces = {
      admin: [Portal, pages], officer: [OfficerPortal, officerPages],
      student: [StudentPortal, studentPages], recruiter: [RecruiterPortal, recruiterPages],
    };
    const [Workspace, navigation] = workspaces[privateSlug];
    const section = subpage || 'dashboard';
    if (!Object.hasOwn(navigation, section)) return <main className="signin"><section className="panel">
      <h1>Page not found</h1><Link to={currentPortal}>Go to your portal</Link></section></main>;
    if (subpage === 'dashboard') return <Navigate replace to={sectionPath(privateSlug, section)}/>;
    return <DashboardLayout key={privateSlug} slug={privateSlug} portal={portals[privateSlug]} pages={navigation}
      section={section} user={session.user} signOut={signOut} themeControl={themeControl}>
      <Workspace key={pathname + location.search} section={section} session={session} request={request} signOut={signOut}
        updateUser={user => setSession(value => value && ({ ...value, user }))}/>
    </DashboardLayout>;
  }
  if (loginSlug && !resetToken) {
    const role = portals[loginSlug];
    if (currentPortal === '/' + loginSlug) {
      const next = location.state?.next;
      return <Navigate replace to={typeof next === 'string' && next.startsWith(currentPortal + '/') ? next : currentPortal}/>;
    }
    return <AuthLayout title={role.name + ' sign in'} role={role} themeControl={themeControl}>
      {registered && loginSlug === 'student' && <p role="status" className="alert alert-success">Student account created. Sign in to complete your profile.</p>}
      {logoutError && <div role="alert" className="alert alert-danger">{logoutError} <button className="btn btn-link" onClick={signOut}>Sign out again</button></div>}
      {currentPortal && <p><Link to={currentPortal}>Continue to your current dashboard</Link></p>}
      <LoginForm key={loginSlug} slug={loginSlug} onLogin={async body => {
        const next = await cookieOperation('login', { ...body, portalRole: role.role });
        if (next.user.role !== role.role) {
          setSession(null);
          await cookieOperation('logout');
          throw new Error('This account belongs to a different portal.');
        }
        setRegistered(false);
        setSession(next);
      }}/>
      {loginSlug === 'student' && <p className="mt-3 mb-0"><Link to="/register">Register as a student</Link></p>}
    </AuthLayout>;
  }
  const origin = Object.hasOwn(portals, location.state?.slug) ? '/login/' + location.state.slug : '/login';
  return <AuthLayout title={resetToken ? 'Reset password' : recovery ? 'Forgot password' : 'Student registration'}
    role={register ? portals.student : undefined} themeControl={themeControl}>
    {recoveryMessage && !register && <p role="status" className="alert alert-success">{recoveryMessage}</p>}
    {resetToken ? <Form key="reset" button="Set new password" fields={[[ 'password', 'New password', 'password' ]]} onSave={async body => {
      await request('auth/reset-password', null, 'POST', { ...body, token: resetToken });
      setRecoveryMessage('Password changed. Sign in with your new password.');
      setResetToken(null);
      setRestoring(false);
      navigate('/forgot-password', { replace: true });
    }}/> : recovery ? <Form key="recovery" button="Request reset link" fields={[[ 'email', 'Account email', 'email' ]]} onSave={async body => {
      await request('auth/forgot-password', null, 'POST', body);
      setRecoveryMessage('If an active account uses that email, a reset link will be sent.');
    }}/> : <Form key="register" fields={[[ 'name', 'Full name' ], [ 'email', 'Email', 'email' ], [ 'password', 'Password (minimum 10 characters)', 'password' ]]}
      button="Create student account" onSave={async body => {
        await request('student/register', null, 'POST', body);
        setRegistered(true);
        navigate('/login/student');
      }}/>}
    <p className="mt-3 mb-0"><Link to={register ? '/login/student' : origin} onClick={() => {
      setResetToken(null);
      setRestoring(false);
      setRecoveryMessage('');
    }}>Back to sign-in</Link></p>
  </AuthLayout>;
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<BrowserRouter><App/></BrowserRouter>);
