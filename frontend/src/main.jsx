import { isPublicSitePath, PublicSite } from './PublicSite.jsx';
import { BrowserRouter, Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { RecruiterPortal } from './RecruiterPortal.jsx';
import { StudentPortal } from './StudentPortal.jsx';
import { OfficerPortal } from './OfficerPortal.jsx';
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
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.message), { status: response.status });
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

function Portal({ session, signOut, updateUser }) {
  const [section, setSection] = useState('dashboard');
  const [data, setData] = useState();
  const [error, setError] = useState('');
  const [editor, setEditor] = useState(null);
  const [filters, setFilters] = useState({});
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const token = session.accessToken;
  const resource = resources[section];
  const pages = { dashboard: 'Overview', users: 'Users', departments: 'Departments',
    'academic-batches': 'Academic batches', settings: 'Settings', 'audit-logs': 'Audit history', profile: 'My profile' };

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

  function navigate(next) {
    if (next === section) return;
    setData(undefined);
    setError('');
    setPage(1);
    setFilters({});
    setEditor(null);
    setSection(next);
  }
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
  return <div className="portal">
    <aside>
      <div className="brand">Placement Cell</div>
      <p className="small text-white-50">Administration</p>
      <nav aria-label="Administration">
        {Object.entries(pages).map(([key, title]) => <button key={key} className={key === section ? 'selected' : ''} onClick={() => navigate(key)} aria-current={key === section ? 'page' : undefined}>{title}</button>)}
      </nav>
    </aside>
    <div className="workspace">
      <header><span>{session.user.name}</span><button className="btn btn-outline-secondary btn-sm" onClick={signOut}>Sign out</button></header>
      <main>
        <div className="section-heading"><h1>{pages[section]}</h1>{resource && <button className="btn btn-primary" onClick={() => setEditor({})}>Add record</button>}</div>
        {error ? <p role="alert" className="text-danger">{error}</p> : data === undefined && <p role="status">Loading…</p>}
        {editor && <section className="panel">
          <div className="section-heading"><h2>{editor.reset ? 'Reset password' : editor.record ? 'Edit record' : 'New record'}</h2>
            <button className="btn btn-outline-secondary btn-sm" onClick={() => setEditor(null)}>Cancel</button></div>
          <Form key={(editor.record?._id ?? 'new') + Boolean(editor.reset)} fields={editFields} initial={editor.reset ? {} : editor.record} onSave={save}/>
        </section>}
        {section === 'dashboard' && data && <>
          <div className="metrics">{cards.map(([title, value]) => <div className="panel metric" key={title}><span>{title}</span><strong>{value}</strong></div>)}</div>
          <section className="panel"><h2>Student verification</h2>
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
            {tableFields.map(([key,, type]) => <td key={key}>{type === 'checkbox' ? record[key] ? 'Yes' : 'No' : type === 'role' ? label(record[key]) : record[key]}</td>)}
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
      </main>
    </div>
  </div>;
}

const portalPaths = { ADMIN: '/admin', PLACEMENT_OFFICER: '/officer', STUDENT: '/student', RECRUITER: '/recruiter' };
const publicPaths = ['/', '/register', '/forgot-password'];

function cookieOperation(action) {
  const execute = () => request('auth/' + action, null, 'POST');
  return navigator.locks ? navigator.locks.request('placement-session', execute) : execute();
}

export function App() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const register = pathname === '/register';
  const recovery = pathname === '/forgot-password';
  const [session, setSession] = useState(null);
  const [registered, setRegistered] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('placement-theme') === 'dark' ? 'dark' : 'light');
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('reset'));
  const [restoring, setRestoring] = useState(!resetToken);
  const signOut = React.useCallback(() => {
    setSession(null);
    void cookieOperation('logout').catch(() => {});
  }, []);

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
    const timer = setTimeout(() => {
      cookieOperation('refresh').then(value => {
        if (live) setSession(value);
      }).catch(err => {
        if (live && err.status === 401) setSession(null);
      });
    }, 13 * 60 * 1000);
    return () => { live = false; clearTimeout(timer); };
  }, [session?.accessToken]);

  useEffect(() => {
    document.documentElement.dataset.bsTheme = theme;
    localStorage.setItem('placement-theme', theme);
  }, [theme]);

  const themeControl = <button className="btn btn-sm btn-outline-secondary theme-control"
    onClick={() => setTheme(value => value === 'dark' ? 'light' : 'dark')} aria-pressed={theme === 'dark'}>Dark mode</button>;
  function wrap(portal) {
    return <>{themeControl}{portal}</>;
  }

  if (restoring) return <main className="signin"><p role="status">Restoring your session…</p></main>;
  if (isPublicSitePath(pathname)) return <PublicSite path={pathname} themeControl={themeControl} request={request}/>;
  const currentPortal = session && portalPaths[session.user.role];
  const privateRoute = Object.values(portalPaths).includes(pathname);
  const denied = pathname === '/403' || (currentPortal && privateRoute && currentPortal !== pathname);
  const missing = !resetToken && !privateRoute && !publicPaths.includes(pathname);
  if (denied || missing) return <main className="signin">
    {themeControl}
    <section className="panel">
      <h1>{denied ? 'Access denied' : 'Page not found'}</h1>
      <p>{denied ? 'Your current account cannot open this portal.' : 'The requested page could not be found.'}</p>
      <Link className="btn btn-primary" to={currentPortal || '/home'}>{currentPortal ? 'Go to your portal' : 'Go to placement home'}</Link>
    </section>
  </main>;
  if (currentPortal && pathname !== currentPortal) return <Navigate replace to={currentPortal}/>;
  if (!session && privateRoute) return <Navigate replace to="/"/>;
  if (session?.user.role === 'PLACEMENT_OFFICER') return wrap(<OfficerPortal session={session} request={request} signOut={signOut}/>);
  if (session?.user.role === 'STUDENT') return wrap(<StudentPortal session={session} request={request} signOut={signOut} updateUser={user => setSession({ ...session, user })}/>);
  if (session?.user.role === 'RECRUITER') return wrap(<RecruiterPortal session={session} request={request} signOut={signOut}/>);
  if (session) return wrap(<Portal session={session} signOut={signOut} updateUser={user => setSession({ ...session, user })}/>);
  return <main className="signin">
    {themeControl}
    <section className="panel">
      <p className="eyebrow"><Link to="/home">Placement Cell</Link></p>
      <h1>{resetToken ? 'Reset password' : recovery ? 'Forgot password' : register ? 'Student registration' : 'Placement portal sign-in'}</h1>
      {recoveryMessage && <p role="status" className="text-success">{recoveryMessage}</p>}
      {registered && !register && <p role="status" className="text-success">Student account created. Sign in to complete your profile.</p>}
      {resetToken ? <Form key="reset" button="Set new password" fields={[[ 'password', 'New password', 'password' ]]} onSave={async body => {
        await request('auth/reset-password', null, 'POST', { ...body, token: resetToken });
        setResetToken(null);
        setRecoveryMessage('Password changed. Sign in with your new password.');
      }}/> : recovery ? <Form key="recovery" button="Request reset link" fields={[[ 'email', 'Account email', 'email' ]]} onSave={async body => {
        await request('auth/forgot-password', null, 'POST', body);
        setRecoveryMessage('If an active account uses that email, a reset link will be sent.');
      }}/> : register ? <Form key="register" fields={[[ 'name', 'Full name' ], [ 'email', 'Email', 'email' ], [ 'password', 'Password (minimum 10 characters)', 'password' ]]}
        button="Create student account" onSave={async body => {
          await request('student/register', null, 'POST', body);
          setRegistered(true);
          navigate('/');
        }}/> : <Form key="login" fields={[[ 'email', 'Email', 'email' ], [ 'password', 'Password', 'password' ]]} button="Sign in" onSave={async body => {
        const next = await request('auth/login', null, 'POST', body);
        if (!['ADMIN', 'PLACEMENT_OFFICER', 'STUDENT', 'RECRUITER'].includes(next.user.role)) throw new Error('Your browser portal is not available yet');
        setSession(next);
      }}/>}
      {recovery || resetToken ? <Link to="/" className="btn btn-link px-0 mt-3" onClick={() => {
        setResetToken(null); setRecoveryMessage('');
      }}>Back to sign-in</Link> : <div className="d-flex flex-wrap gap-3 mt-3">
        <Link to={register ? '/' : '/register'} className="btn btn-link px-0" onClick={() => setRecoveryMessage('')}>
          {register ? 'Back to sign-in' : 'Register as a student'}
        </Link>
        {!register && <Link to="/forgot-password" className="btn btn-link px-0" onClick={() => setRecoveryMessage('')}>Forgot password?</Link>}
      </div>}
    </section>
  </main>;
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<BrowserRouter><App/></BrowserRouter>);
