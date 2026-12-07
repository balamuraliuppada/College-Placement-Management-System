import { Editor, field, number } from './PlacementEditor.jsx';
import { DashboardMetrics, DashboardPanel } from './DashboardOverview.jsx';
import { ReportChart } from './ReportChart.jsx';
import { Moon } from 'lucide-react';
import { DashboardLayout, sectionPath } from './DashboardLayout.jsx';
import { AuthLayout, LoginForm, PortalSelection } from './AuthPages.jsx';
import { Loading, portals } from './PlacementUI.jsx';
import { isPublicSitePath, PublicSite } from './PublicSite.jsx';
import { BrowserRouter, Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { StudentPortal, studentPages } from './StudentPortal.jsx';
import { OfficerPortal, officerPages } from './OfficerPortal.jsx';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap.min.css';
import './portal.css';
import './cpms-theme.css';

const roles = ['PLACEMENT_OFFICER', 'STUDENT'];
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
  return <div className="table-responsive"><table className="table table-hover align-middle mb-0">
    <thead><tr><th scope="col">Activity</th><th scope="col">Performed by</th><th scope="col">Time</th></tr></thead>
    <tbody>{records.map(record => <tr key={record._id}><td>{record.action}</td>
      <td>{record.actorEmail}</td><td>{new Date(record.createdAt).toLocaleString('en-IN')}</td>
    </tr>)}</tbody>
  </table></div>;
}

const pages = { dashboard: 'Dashboard', students: 'Students', officers: 'Placement Officers', departments: 'Departments',
  'academic-batches': 'Academic Batches', reports: 'Reports', 'audit-logs': 'Activity Logs', settings: 'Settings', profile: 'My profile', users: 'Users' };
const adminRole = { students: 'STUDENT', officers: 'PLACEMENT_OFFICER' };

function Portal({ session, signOut, updateUser, section }) {
  const [data, setData] = useState();
  const [catalog, setCatalog] = useState(null);
  const [academicBusy, setAcademicBusy] = useState(false);
  const [error, setError] = useState('');
  const [editor, setEditor] = useState(null);
  const location = useLocation();
  const search = new URLSearchParams(location.search).get('search') ?? '';
  const [filters, setFilters] = useState(() => search ? { search } : {});
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const token = session.accessToken;
  const roleFilter = adminRole[section];
  const endpoint = roleFilter ? 'users' : section === 'reports' ? 'dashboard' : section;
  const users = endpoint === 'users';
  const resource = resources[endpoint];

  useEffect(() => {
    setFilters(search ? { search } : {});
    setPage(1);
  }, [search]);
  useEffect(() => {
    let current = true;
    if (section === 'profile') {
      setData(session.user);
      return;
    }
    setData(undefined);
    setError('');
    const suffix = users || section === 'audit-logs' ? '?' + new URLSearchParams({ page, ...(users && filters), ...(roleFilter && { role: roleFilter }) }) : '';
    request('admin/' + endpoint + suffix, token).then(result => {
      if (current) setData(result);
    }).catch(err => {
      if (!current) return;
      if (err.status === 401) signOut();
      else setError(err.message);
    });
    return () => { current = false; };
  }, [section, endpoint, users, roleFilter, page, filters, revision, token, session.user, signOut]);

  useEffect(() => {
    if (section !== 'students') return;
    let active = true;
    request('admin/student-catalog', token).then(result => { if (active) setCatalog(result); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [section, token]);

  async function saveAcademic(body) {
    setAcademicBusy(true);
    setError('');
    try {
      await request('admin/student-profiles/' + editor.record._id, token, 'PUT', body);
      setEditor(null);
      refresh(value => value + 1);
    } catch (error) { setError(error.message); }
    finally { setAcademicBusy(false); }
  }

  async function exportStudents() {
    try {
      const response = await fetch('/api/v1/admin/students.csv?' + new URLSearchParams(section === 'students' ? filters : {}),
        { headers: { Authorization: 'Bearer ' + token } });
      if (!response.ok) throw new Error((await response.json()).message || 'Could not download the student report.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'college-students.csv';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setError(error.message); }
  }

  async function toggleAccount(record) {
    if (!window.confirm((record.active ? 'Deactivate ' : 'Reactivate ') + record.name + '?')) return;
    setError('');
    try {
      await request('admin/users/' + record._id, token, 'PATCH', { active: !record.active });
      refresh(value => value + 1);
    } catch (error) { setError(error.message); }
  }

  async function save(body) {
    if (section === 'profile') updateUser(await request('admin/profile', token, 'PATCH', body));
    else if (section === 'settings') await request('admin/settings', token, 'PUT', body);
    else if (editor.reset) await request('admin/users/' + editor.record._id + '/password', token, 'POST', body);
    else {
      const id = editor.record?._id;
      await request('admin/' + endpoint + (id ? '/' + id : ''), token, id ? users ? 'PATCH' : 'PUT' : 'POST',
        roleFilter ? { ...body, role: roleFilter } : body);
    }
    setEditor(null);
    refresh(value => value + 1);
  }

  const records = data?.records ?? (Array.isArray(data) ? data : []);
  const tableFields = (resource?.fields ?? []).filter(([key]) => !roleFilter || key !== 'role');
  const editFields = editor?.reset ? [['password', 'New password', 'password']]
    : users && editor && !editor.record
      ? [...tableFields.filter(([key]) => key !== 'active'), ['password', 'Password', 'password']]
      : tableFields;
  const academicFields = catalog && [
    field('rollNumber', 'Roll number'),
    field('department', 'Department', 'select', catalog.departments.map(row => [row._id, row.name])),
    field('batch', 'Academic batch', 'select', catalog.batches.map(row => [row._id, row.admissionYear + ' - ' + row.graduationYear])),
    number('cgpa', 'CGPA', 0, 10), number('backlogs', 'Active backlogs', 0, 100, 1),
    number('ssc', 'SSC percentage', 0, 100), number('intermediate', 'Intermediate percentage', 0, 100),
    field('phone', 'Contact phone', 'tel'),
  ];
  const cards = data?.groups ? [
    ['Total students', data.groups.find(group => group._id === 'STUDENT')?.count ?? 0, 'people'],
    ['Placement officers', data.groups.find(group => group._id === 'PLACEMENT_OFFICER')?.count ?? 0, 'user'],
    ['Departments', data.departments, 'cap'], ['Companies', data.activeCompanies, 'building'],
    ['Placement drives', data.totalDrives, 'briefcase'], ['Selected students', data.selectedStudents, 'shield'],
    ['Verified student selection rate', data.selectionRate === null ? 'Unavailable' : data.selectionRate.toFixed(1) + '%', 'chart'],
    ['Highest selected package', data.highestPackage == null ? 'Unavailable' : data.highestPackage + ' LPA', 'file'],
  ] : [];
  return <>
        {section !== 'dashboard' && <div className="section-heading"><h1>{pages[section]}</h1>
          {resource && <button className="btn btn-primary" onClick={() => setEditor({})}>Add record</button>}
          {section === 'reports' && <button className="btn btn-primary" onClick={exportStudents}>Export placement roster</button>}
        </div>}
        {error ? <p role="alert" className="text-danger">{error}</p> : data === undefined && <Loading/>}
        {editor?.academic && academicFields && <Editor key={editor.record._id} title={'Academic profile for ' + editor.record.name}
          fields={academicFields} record={editor.record.profile} busy={academicBusy} submit={saveAcademic} cancel={() => setEditor(null)}/>}
        {editor && !editor.academic && <section className="panel">
          <div className="section-heading"><h2>{editor.reset ? 'Reset password' : editor.record ? 'Edit record' : 'New record'}</h2>
            <button className="btn btn-outline-secondary btn-sm" onClick={() => setEditor(null)}>Cancel</button></div>
          <Form key={(editor.record?._id ?? 'new') + Boolean(editor.reset)} fields={editFields} initial={editor.reset ? {} : editor.record} onSave={save}/>
        </section>}
        {['dashboard', 'reports'].includes(section) && data && <>
          <div className="cpms-intro"><div>{section === 'dashboard' && <h1>Welcome back, {session.user.name}</h1>}
            <p>Monitor college placements and manage institutional records.</p></div></div>
          <DashboardMetrics items={cards}/>
          <div className="cpms-dashboard-grid">
            <DashboardPanel title="Department-wise placement performance">
              <ReportChart values={Object.fromEntries(data.placementGroups.filter(group => group.eligible > 0)
                .map(group => [group.code ?? group.name, Math.round(1000 * group.selected / group.eligible) / 10]))}
                label="Verified students selected (%)" integer={false}/>
              {data.placementGroups.length ? <div className="cpms-chart-key">{data.placementGroups.map(group =>
                <span key={group.name}>{group.code ?? group.name} <strong>{group.selected}/{group.eligible}</strong></span>)}</div>
                : <p>No verified student profiles.</p>}
            </DashboardPanel>
            <DashboardPanel title="Student placement status">
              <ReportChart type="doughnut" values={data.placementStatus} label="Student placement status"/>
              <div className="cpms-chart-key">{Object.entries(data.placementStatus).map(([title, value]) =>
                <span key={title}>{title} <strong>{value}</strong></span>)}</div>
            </DashboardPanel>
          </div>
          <DashboardPanel title="Recent activity" to="/admin/audit-logs"><Activity records={data.recentActivity}/></DashboardPanel>
        </>}
        {section === 'audit-logs' && data && <section className="panel"><Activity records={records}/></section>}
        {section === 'settings' && data !== undefined && <section className="panel"><Form fields={settingsFields} initial={data ?? {}} onSave={save}/></section>}
        {section === 'profile' && data && <section className="panel"><p>{data.email}</p><Form fields={[[ 'name', 'Display name' ]]} initial={data} onSave={save}/></section>}
        {resource && data && <section className="panel">
          {users && <form className="search" onSubmit={event => {
            event.preventDefault();
            setPage(1);
            setFilters(Object.fromEntries([...new FormData(event.currentTarget)].filter(([, value]) => value)));
          }}>
            <input className="form-control" name="search" defaultValue={search} aria-label="Search users" placeholder="Search by name or email"/>
            {!roleFilter && <select className="form-select" name="role" aria-label="Filter by role">
              <option value="">All roles</option>
              {['ADMIN', ...roles].map(role => <option key={role} value={role}>{label(role)}</option>)}
            </select>}
            <select className="form-select" name="active" aria-label="Filter by account status">
              <option value="">All statuses</option><option value="true">Active</option><option value="false">Inactive</option>
            </select>
            {section === 'students' && catalog && <>
              <select className="form-select" name="department" aria-label="Department"><option value="">All departments</option>
                {catalog.departments.map(row => <option key={row._id} value={row._id}>{row.name}</option>)}</select>
              <select className="form-select" name="batch" aria-label="Academic batch"><option value="">All batches</option>
                {catalog.batches.map(row => <option key={row._id} value={row._id}>{row.graduationYear}</option>)}</select>
              <select className="form-select" name="placement" aria-label="Placement status"><option value="">All placement statuses</option>
                <option value="SELECTED">Selected</option><option value="IN_PROCESS">In process</option><option value="NOT_PLACED">Not placed</option>
              </select>
            </>}
            <button className="btn btn-outline-primary">Search</button>
            {section === 'students' && <button type="button" className="btn btn-outline-secondary" onClick={exportStudents}>Export CSV</button>}
          </form>}
          {records.length ? <div className="table-responsive"><table className="table align-middle"><thead><tr>
            {tableFields.map(([key, title]) => <th key={key}>{title}</th>)}
            {section === 'students' && <><th>Academic profile</th><th>Placement</th></>}<th>Actions</th>
          </tr></thead><tbody>{records.map(record => <tr key={record._id}>
            {tableFields.map(([key,, type]) => <td key={key}>{type === 'checkbox' ? users
              ? <span className={'badge ' + (record[key] ? 'text-bg-success' : 'text-bg-secondary')}>{record[key] ? 'Active' : 'Inactive'}</span>
              : record[key] ? 'Yes' : 'No'
              : type === 'role' ? <span className="badge text-primary-emphasis bg-primary-subtle">{label(record[key])}</span> : record[key]}</td>)}
            {section === 'students' && <><td>{record.profile ? <details><summary>{record.profile.rollNumber}</summary>
              <div>{record.profile.department?.name}</div><div>Class of {record.profile.batch?.graduationYear}</div>
              <div>CGPA {record.profile.cgpa} / Backlogs {record.profile.backlogs}</div><div>{record.profile.phone}</div>
            </details> : <span className="text-secondary">Profile pending</span>}</td><td>{record.placement}</td></>}
            <td>{record.role !== 'ADMIN' && <>
              <button className="btn btn-link btn-sm" onClick={() => setEditor({ record })}>Edit</button>
              {users && <>
                <button className="btn btn-link btn-sm" onClick={() => setEditor({ record, reset: true })}>Reset password</button>
                <button className="btn btn-link btn-sm" onClick={() => toggleAccount(record)}>{record.active ? 'Deactivate' : 'Reactivate'}</button>
              </>}
              {section === 'students' && academicFields && <button className="btn btn-link btn-sm" onClick={() => setEditor({ record, academic: true })}>Edit academics</button>}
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
  const recovery = pathname === '/forgot-password';
  const [session, setSession] = useState(null);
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

  const publicSite = !resetToken && isPublicSitePath(pathname);
  const themeControl = <button className="btn btn-sm btn-outline-secondary theme-control" type="button"
    onClick={() => setTheme(value => value === 'dark' ? 'light' : 'dark')} aria-label="Dark mode" aria-pressed={theme === 'dark'}>
    {publicSite ? <Moon size={17} aria-hidden="true"/> : 'Dark mode'}
  </button>;

  const currentPortal = session && portalPaths[session.user.role];
  if (publicSite) {
    return <PublicSite path={pathname} themeControl={themeControl} request={request}/>;
  }
  if (pathname === '/login' && !resetToken) return <PortalSelection themeControl={themeControl} currentPortal={currentPortal}/>;
  if (restoring && (privateSlug || loginSlug)) return <main className="signin"><Loading label="Restoring your session"/></main>;
  const denied = pathname === '/403' || (session && privateSlug && session.user.role !== portals[privateSlug].role);
  const missing = !resetToken && !privateSlug && !loginSlug && !recovery;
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
      student: [StudentPortal, studentPages],
    };
    const [Workspace, navigation] = workspaces[privateSlug];
    const section = subpage || 'dashboard';
    if (!Object.hasOwn(navigation, section)) return <main className="signin"><section className="panel">
      <h1>Page not found</h1><Link to={currentPortal}>Go to your portal</Link></section></main>;
    if (subpage === 'dashboard') return <Navigate replace to={sectionPath(privateSlug, section)}/>;
    return <DashboardLayout key={privateSlug} slug={privateSlug} portal={portals[privateSlug]} pages={navigation}
      section={section} user={session.user} signOut={signOut} themeControl={themeControl} token={session.accessToken} request={request}>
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
      {logoutError && <div role="alert" className="alert alert-danger">{logoutError} <button className="btn btn-link" onClick={signOut}>Sign out again</button></div>}
      {currentPortal && <p><Link to={currentPortal}>Continue to your current dashboard</Link></p>}
      <LoginForm key={loginSlug} slug={loginSlug} onLogin={async body => {
        const next = await cookieOperation('login', { ...body, portalRole: role.role });
        if (next.user.role !== role.role) {
          setSession(null);
          await cookieOperation('logout');
          throw new Error('This account belongs to a different portal.');
        }
        setSession(next);
      }}/>
    </AuthLayout>;
  }
  const origin = Object.hasOwn(portals, location.state?.slug) ? '/login/' + location.state.slug : '/login';
  return <AuthLayout title={resetToken ? 'Reset password' : 'Forgot password'} themeControl={themeControl}>
    {recoveryMessage && <p role="status" className="alert alert-success">{recoveryMessage}</p>}
    {resetToken ? <Form key="reset" button="Set new password" fields={[[ 'password', 'New password', 'password' ]]} onSave={async body => {
      await request('auth/reset-password', null, 'POST', { ...body, token: resetToken });
      setRecoveryMessage('Password changed. Sign in with your new password.');
      setResetToken(null);
      setRestoring(false);
      navigate('/forgot-password', { replace: true });
    }}/> : <Form key="recovery" button="Request reset link" fields={[[ 'email', 'Account email', 'email' ]]} onSave={async body => {
      await request('auth/forgot-password', null, 'POST', body);
      setRecoveryMessage('If an active account uses that email, a reset link will be sent.');
    }}/>}
    <p className="mt-3 mb-0"><Link to={origin} onClick={() => {
      setResetToken(null);
      setRestoring(false);
      setRecoveryMessage('');
    }}>Back to sign-in</Link></p>
  </AuthLayout>;
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<BrowserRouter><App/></BrowserRouter>);
