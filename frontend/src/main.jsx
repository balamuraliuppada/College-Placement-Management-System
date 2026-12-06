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
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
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

function App() {
  const [session, setSession] = useState(null);
  const [register, setRegister] = useState(false);
  const [registered, setRegistered] = useState(false);
  const signOut = React.useCallback(() => setSession(null), []);
  if (session?.user.role === 'PLACEMENT_OFFICER') return <OfficerPortal session={session} request={request} signOut={signOut}/>;
  if (session?.user.role === 'STUDENT') return <StudentPortal session={session} request={request} signOut={signOut} updateUser={user => setSession({ ...session, user })}/>;
  if (session?.user.role === 'RECRUITER') return <RecruiterPortal session={session} request={request} signOut={signOut}/>;
  if (session) return <Portal session={session} signOut={signOut} updateUser={user => setSession({ ...session, user })}/>;
  return <main className="signin">
    <section className="panel">
      <p className="eyebrow">Placement Cell</p>
      <h1>{register ? 'Student registration' : 'Placement portal sign-in'}</h1>
      {registered && !register && <p role="status" className="text-success">Student account created. Sign in to complete your profile.</p>}
      {register ? <Form key="register" fields={[[ 'name', 'Full name' ], [ 'email', 'Email', 'email' ], [ 'password', 'Password (minimum 10 characters)', 'password' ]]}
        button="Create student account" onSave={async body => {
          await request('student/register', null, 'POST', body);
          setRegistered(true);
          setRegister(false);
        }}/> : <Form key="login" fields={[[ 'email', 'Email', 'email' ], [ 'password', 'Password', 'password' ]]} button="Sign in" onSave={async body => {
        const next = await request('auth/login', null, 'POST', body);
        if (!['ADMIN', 'PLACEMENT_OFFICER', 'STUDENT', 'RECRUITER'].includes(next.user.role)) throw new Error('Your browser portal is not available yet');
        setSession(next);
      }}/>}
      <button type="button" className="btn btn-link px-0 mt-3" onClick={() => setRegister(value => !value)}>
        {register ? 'Back to sign-in' : 'Register as a student'}
      </button>
    </section>
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
