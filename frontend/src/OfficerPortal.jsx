import { Link, useLocation } from 'react-router-dom';
import { DashboardMetrics, DashboardPanel } from './DashboardOverview.jsx';
import { Feedback, Loading } from './PlacementUI.jsx';
import { ReportChart } from './ReportChart.jsx';
import React, { useEffect, useState } from 'react';
import { Editor, date, driveFields, field, list, number } from './PlacementEditor.jsx';

export const officerPages = { dashboard: 'Dashboard', announcements: 'Announcements', companies: 'Companies',
  drives: 'Placement Drives', applications: 'Applications', interviews: 'Interviews', results: 'Results & Offers',
  reports: 'Reports', students: 'Student Records', settings: 'Settings' };

function ReportBreakdown({ report }) {
  const [view, setView] = useState('departments');
  const views = {
    departments: ['Departments', ['Department', 'Eligible students', 'Placed students'], report.departments.map(row => [row.name, row.eligible, row.placed])],
    batches: ['Batches', ['Batch', 'Eligible students', 'Placed students'], report.batches.map(row => [row.name, row.eligible, row.placed])],
    companies: ['Companies', ['Company', 'Applications', 'Selections'], report.companies.map(row => [row.name, row.applications, row.selected])],
    drives: ['Drives', ['Drive', 'Applications', 'Selections'], report.drives.map(row => [row.name, row.applications, row.selected])],
    salary: ['Salary distribution', ['Salary band', 'Selected applications'], Object.entries(report.salary)],
    rounds: ['Interview rounds', ['Round', 'Scheduled', 'Completed'], report.rounds.map(row => [row._id, row.scheduled, row.completed])],
    placed: ['Placed students', ['Name', 'Roll number', 'Department'], report.roster.filter(row => row.placed).map(row => [row.name, row.rollNumber, row.department])],
    unplaced: ['Unplaced students', ['Name', 'Roll number', 'Department'], report.roster.filter(row => !row.placed).map(row => [row.name, row.rollNumber, row.department])],
  };
  const [title, columns, rows] = views[view];
  return <section className="panel">
    <h2>Placement summary</h2>
    <p>{report.placement.placed} placed · {report.placement.unplaced} unplaced · {report.placement.eligible} active and verified</p>
    {report.placement.percentage !== null && <p>Selection rate: {report.placement.percentage.toFixed(1)}%</p>}
    <label className="field"><span>Breakdown</span><select className="form-select" value={view} onChange={event => setView(event.target.value)}>
      {Object.entries(views).map(([key, [name]]) => <option value={key} key={key}>{name}</option>)}
    </select></label>
    <h3 className="h6">{title}</h3>
    {view === 'salary' && <ReportChart values={report.salary} label="Selected applications by salary band"/>}
    {rows.length ? <div className="table-responsive"><table className="table">
      <thead><tr>{columns.map(column => <th key={column}>{column}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, cell) => <td key={cell}>{value ?? 'Unknown'}</td>)}</tr>)}</tbody>
    </table></div> : <p>No records match these filters.</p>}
  </section>;
}


export function OfficerPortal({ session, request, signOut, updateUser, section }) {
  const [catalog, setCatalog] = useState(null);
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const location = useLocation();
  const search = new URLSearchParams(location.search).get('search') ?? '';
  const driveFilter = new URLSearchParams(location.search).get('drive') ?? '';
  const [filters, setFilters] = useState(() => ({ ...(search && { search }), ...(driveFilter && { drive: driveFilter }) }));
  const [candidate, setCandidate] = useState(null);
  const [editor, setEditor] = useState(() =>
    ['drives', 'announcements'].includes(section) && new URLSearchParams(location.search).has('new') ? {} : null);
  const [accountMessage, setAccountMessage] = useState('');
  const [eligibility, setEligibility] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const token = session.accessToken;
  const applications = ['applications', 'results'].includes(section);
  const path = section === 'reports' ? 'officer/reports/applications' : ['companies', 'drives'].includes(section) ? 'placement/' + section
    : applications ? 'recruitment/applications' : section === 'interviews' ? 'recruitment/interviews' : 'officer/' + section;

  function showError(err) {
    if (err.status === 401) signOut();
    else setError(err.message);
  }
  useEffect(() => {
    if (section === 'settings') return;
    let live = true;
    request('officer/catalog', token).then(value => { if (live) setCatalog(value); })
      .catch(err => { if (live) showError(err); });
    return () => { live = false; };
  }, [section, token, revision]);
  useEffect(() => {
    setFilters({ ...(search && { search }), ...(driveFilter && { drive: driveFilter }) });
    setPage(1);
  }, [search, driveFilter]);
  useEffect(() => {
    if (section === 'settings') return;
    let live = true;
    const query = new URLSearchParams({ ...filters, page, ...(section === 'results' && { results: 'true' }) });
    request(path + '?' + query, token).then(value => { if (live) setData(value); })
      .catch(err => { if (live) showError(err); });
    return () => { live = false; };
  }, [path, section, filters, page, token, revision]);

  async function perform(action, reload = true) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      if (reload) {
        setEditor(null);
        setEligibility(null);
        refresh(count => count + 1);
      }
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  }
  async function create() {
    if (section !== 'students') { setEditor({}); return; }
    await perform(async () => setEditor({ accounts: await request('officer/student-accounts', token) }), false);
  }
  async function download(path, filename) {
    await perform(async () => {
      const response = await fetch('/api/v1/' + path,
        { headers: { Authorization: 'Bearer ' + token } });
      if (!response.ok) {
        const result = await response.json();
        throw Object.assign(new Error(result.message), { status: response.status });
      }
      const url = URL.createObjectURL(await response.blob());
      const download = document.createElement('a');
      download.href = url;
      download.download = filename;
      download.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, false);
  }

  const options = (values, title) => (values ?? []).map(value => [value._id, title(value)]);
  const departments = options(catalog?.departments, value => value.code + ' · ' + value.name);
  const batches = options(catalog?.batches, value => value.admissionYear + '–' + value.graduationYear);
  const fields = {
    companies: [field('name', 'Company name'), field('industry', 'Industry'), field('description', 'Description', 'textarea'),
      field('website', 'Website', 'url'), field('contactEmail', 'Contact email', 'email'),
      { ...field('logo', 'Company logo (PNG or JPEG, up to 64 KB)', 'file'), accept: 'image/png,image/jpeg' }],
    drives: driveFields(catalog),
    students: [field('user', 'Student account', 'select', options(editor?.record ? [editor.record.user].filter(Boolean) : editor?.accounts, value => value.name + ' · ' + value.email)),
      field('rollNumber', 'Roll number'), field('department', 'Department', 'select', departments), field('batch', 'Batch', 'select', batches),
      number('cgpa', 'CGPA', 0, 10), number('backlogs', 'Backlogs', 0, 100, 1), number('ssc', 'SSC percentage', 0, 100),
      number('intermediate', 'Intermediate percentage', 0, 100), list('skills', 'Skills, comma-separated')],
    announcements: [field('title', 'Title'), field('body', 'Announcement', 'textarea'),
      field('department', 'Department (optional)', 'optional-select', departments),
      field('batch', 'Academic batch (optional)', 'optional-select', batches),
      field('priority', 'Priority', 'select', [['NORMAL', 'Normal'], ['IMPORTANT', 'Important']])],
  };
  const offerFields = [number('offerSalaryLpa', 'Offer salary in INR LPA', 0, 1000), field('offerNote', 'Offer details', 'note')];
  const interviewFields = [date('startsAt', 'Start time'), field('location', 'Location or meeting details'), field('instructions', 'Instructions', 'note')];
  const reviewFields = [field('verification', 'Decision', 'select', [['VERIFIED', 'Verify'], ['REJECTED', 'Reject']]),
    field('reviewNote', 'Review note (required for rejection)', 'note')];
  const records = data?.records ?? (Array.isArray(data) ? data : []);
  const titlesByCompany = new Map((catalog?.companies ?? []).map(record => [record._id, record.name]));

  function submit(body) {
    const id = editor.record?._id;
    return perform(async () => {
      if (editor.offer) {
        await request(path + '/' + id + '/offer', token, 'PATCH', body);
      } else if (section === 'companies') {
        const { logo, ...values } = body;
        if (logo?.size > 65536) throw new Error('Choose a logo of at most 64 KB.');
        if (logo?.size) values.logo = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.addEventListener('load', () => resolve(reader.result));
          reader.addEventListener('error', () => reject(new Error('Could not read the logo.')));
          reader.readAsDataURL(logo);
        });
        await request(path + (id ? '/' + id : ''), token, id ? 'PUT' : 'POST', values);
      } else if (editor.reschedule) {
        await request(path + '/' + id, token, 'PATCH', body);
      } else if (section === 'announcements') {
        await request(path + (id ? '/' + id : ''), token, id ? 'PUT' : 'POST', { ...body, draft: true });
      } else if (editor.review) {
        await request(path + '/' + id + '/review', token, 'POST', body);
      } else if (editor.schedule) {
        await request(path + '/' + id + '/interviews', token, 'POST', body);
      } else {
        await request(path + (id ? '/' + id : ''), token, id ? 'PUT' : 'POST', body);
      }
    });
  }
  function transition(record, status) {
    if (['CANCELLED', 'CLOSED'].includes(status) && !window.confirm(status === 'CLOSED' ? 'Close this drive?' : 'Cancel this drive?')) return;
    perform(() => request(path + '/' + record._id + '/transition', token, 'POST', { status }));
  }
  function showEligibility(record, page = 1) {
    perform(async () => {
      const result = await request('officer/drives/' + record._id + '/eligibility?page=' + page, token);
      setEligibility({ record, ...result });
    }, false);
  }

  return <>
        {section !== 'dashboard' && <div className="section-heading"><h1>{officerPages[section]}</h1>
          {fields[section] && catalog && <button disabled={busy} className="btn btn-primary" onClick={create}>Add record</button>}
          {['dashboard', 'reports'].includes(section) && data && <button className="btn btn-outline-primary" onClick={() => window.print()}>Print report</button>}
        </div>}
        <Feedback error>{error}</Feedback>
        {section !== 'settings' && !data && !error && <Loading/>}
        {section === 'settings' && <section className="panel">
          <h2>Account details</h2><p>{session.user.email}</p>
          {accountMessage && <p role="status">{accountMessage}</p>}
          <form onSubmit={event => {
            event.preventDefault();
            const input = Object.fromEntries(new FormData(event.currentTarget));
            perform(async () => { updateUser(await request('auth/account', token, 'PATCH', input)); setAccountMessage('Name updated.'); }, false);
          }}>
            <label className="field"><span>Display name</span><input className="form-control" name="name" required minLength={2} defaultValue={session.user.name}/></label>
            <button className="btn btn-primary" disabled={busy}>Save name</button>
          </form>
          <hr/><h2>Change password</h2>
          <form onSubmit={event => {
            event.preventDefault();
            const input = Object.fromEntries(new FormData(event.currentTarget));
            perform(async () => { await request('auth/password', token, 'POST', input); await signOut(); }, false);
          }}>
            <label className="field"><span>Current password</span><input className="form-control" name="currentPassword" type="password" autoComplete="current-password" required/></label>
            <label className="field"><span>New password</span><input className="form-control" name="newPassword" type="password" autoComplete="new-password" minLength={10} required/></label>
            <button className="btn btn-outline-primary" disabled={busy}>Change password and sign out</button>
          </form>
        </section>}
        {editor && catalog && <Editor busy={busy} key={(editor.record?._id ?? 'new') + !!editor.review} title={editor.review ? 'Review profile' : editor.schedule ? 'Schedule interview' : editor.reschedule ? 'Reschedule interview' : editor.offer ? 'Edit placement offer' : editor.record ? 'Edit record' : 'New record'}
          fields={editor.review ? reviewFields : editor.schedule ? [field('round', 'Selection round', 'select', editor.record.drive.rounds.map(value => [value, value])), ...interviewFields] : editor.reschedule ? interviewFields : editor.offer ? offerFields : fields[section]} record={editor.review ? {} : editor.offer ? { offerSalaryLpa: editor.record.drive?.salaryLpa, ...editor.record } : section === 'announcements' ? { priority: 'NORMAL', ...editor.record } : editor.record} submit={submit} cancel={() => setEditor(null)}/>}
        {section === 'dashboard' && data?.upcoming && <>
          <div className="cpms-intro cpms-campus-intro">
            <div><h1>Welcome back, {session.user.name}</h1><p>Manage drives, interviews and placement offers for your college.</p></div>
            <div className="cpms-quick-actions"><Link className="btn btn-primary btn-sm" to="/officer/drives?new=1">Create drive</Link>
              <Link className="btn btn-light btn-sm" to="/officer/announcements?new=1">New announcement</Link>
              <Link className="btn btn-light btn-sm" to="/officer/reports">Reports</Link></div>
          </div>
          <DashboardMetrics items={[
            ['Active drives', data.activeDrives, 'briefcase'], ['Upcoming drives', data.upcomingCount, 'calendar'],
            ['Total applications', data.applicationGroups.reduce((sum, row) => sum + row.count, 0), 'people'],
            ['Pending reviews', data.applicationGroups.find(row => row._id === 'APPLIED')?.count ?? 0, 'file'],
            ['Shortlisted applications', data.applicationGroups.find(row => row._id === 'SHORTLISTED')?.count ?? 0, 'people'],
            ['Upcoming interviews', data.interviewCount, 'calendar'],
            ['Selected students', data.placed, 'shield'], ['Published offers', data.offers, 'file'],
          ]}/>
          <div className="cpms-dashboard-grid">
            <DashboardPanel title="Department placement progress" to="/officer/reports">
              <ReportChart values={Object.fromEntries(data.departments.map(row => [row.name ?? 'Unknown department', row.selected]))} label="Students selected by department"/>
              {!data.placed && <p>No selections recorded.</p>}
            </DashboardPanel>
            <DashboardPanel title="Recent announcements" to="/officer/announcements">
              {data.announcements.length ? <ul className="cpms-record-list">{data.announcements.map(row =>
                <li key={row._id}><strong>{row.title}</strong><small>{new Date(row.createdAt).toLocaleDateString('en-IN')}</small></li>)}</ul> : <p>No announcements published.</p>}
            </DashboardPanel>
            <DashboardPanel title="Upcoming placement drives" to="/officer/drives">
              {data.upcoming.length ? <ul className="cpms-record-list">{data.upcoming.map(row =>
                <li key={row._id}><strong>{row.title}</strong><small>{new Date(row.driveDate).toLocaleDateString('en-IN')}</small></li>)}</ul> : <p>No upcoming drives.</p>}
            </DashboardPanel>
            <DashboardPanel title="Upcoming interviews" to="/officer/interviews">
              {data.interviews.length ? <ul className="cpms-record-list">{data.interviews.map(row =>
                <li key={row._id}><strong>{row.application?.drive?.title ?? row.round}</strong>
                  <small>{row.round} ? {new Date(row.startsAt).toLocaleString('en-IN')}</small></li>)}</ul> : <p>No upcoming interviews.</p>}
            </DashboardPanel>
          </div>
        </>}
        {['companies', 'drives', 'students', 'applications', 'results'].includes(section) && <form className="panel search" onSubmit={event => {
          event.preventDefault();
          setPage(1);
          setFilters(Object.fromEntries([...new FormData(event.currentTarget)].filter(([, value]) => value)));
        }}>
          {!applications && <input className="form-control" name="search" defaultValue={search} aria-label="Search records" placeholder={section === 'students' ? 'Name or roll number' : 'Search records'}/>}
          {applications && <input className="form-control" name="search" aria-label="Search applicants" placeholder="Name or roll number"/>}
          {applications && <select className="form-select" name="drive" aria-label="Placement drive" defaultValue={driveFilter}>
            <option value="">All drives</option>
            {driveFilter && catalog && !catalog.drives.some(row => row._id === driveFilter) && <option value={driveFilter}>Linked drive</option>}
            {catalog?.drives.map(row => <option key={row._id} value={row._id}>{row.title} / {titlesByCompany.get(row.company) ?? 'Company'}</option>)}
          </select>}
          {applications && <select className="form-select" name="status" aria-label="Application status"><option value="">All statuses</option>{(section === 'results' ? ['SELECTED', 'REJECTED'] : ['APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'SELECTED', 'REJECTED', 'WITHDRAWN']).map(value => <option key={value}>{value}</option>)}</select>}
          {section === 'students' && <>
            <select className="form-select" name="department" aria-label="Department"><option value="">All departments</option>{departments.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
            <select className="form-select" name="batch" aria-label="Batch"><option value="">All batches</option>{batches.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
            <select className="form-select" name="verification" aria-label="Verification"><option value="">All decisions</option>{['PENDING', 'VERIFIED', 'REJECTED'].map(value => <option key={value}>{value}</option>)}</select>
            <input className="form-control" name="minCgpa" type="number" min="0" max="10" step="any" aria-label="Minimum CGPA" placeholder="Minimum CGPA"/>
            <input className="form-control" name="maxBacklogs" type="number" min="0" max="100" aria-label="Maximum backlogs" placeholder="Maximum backlogs"/>
          </>}
          {section === 'drives' && <select className="form-select" name="status" aria-label="Drive status"><option value="">All statuses</option>{['DRAFT', 'PUBLISHED', 'CLOSED', 'COMPLETED', 'CANCELLED'].map(value => <option key={value}>{value}</option>)}</select>}
          <button className="btn btn-outline-primary">Search</button>
          {section === 'students' && <button className="btn btn-outline-secondary" type="button" onClick={() => download('officer/students.csv?' + new URLSearchParams(filters), 'placement-students.csv')}>Export CSV</button>}
        </form>}
        {section === 'reports' && <>
          <form className="panel search" onSubmit={event => {
            event.preventDefault();
            setFilters(Object.fromEntries([...new FormData(event.currentTarget)].filter(([, value]) => value)));
          }}>
            <select className="form-select" name="department" aria-label="Report department"><option value="">All departments</option>{departments.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
            <select className="form-select" name="batch" aria-label="Report batch"><option value="">All batches</option>{batches.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
            <select className="form-select" name="company" aria-label="Report company"><option value="">All companies</option>{[...titlesByCompany].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
            <select className="form-select" name="status" aria-label="Report status"><option value="">All statuses</option>{['APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'SELECTED', 'REJECTED', 'WITHDRAWN'].map(status => <option key={status}>{status}</option>)}</select>
            <label>Updated from<input className="form-control" name="from" type="date"/></label>
            <label>Updated through<input className="form-control" name="to" type="date"/></label>
            <button className="btn btn-primary">Run report</button>
            <button className="btn btn-outline-secondary" type="button" onClick={() => download(path + '.csv?' + new URLSearchParams(filters), 'placement-applications.csv')}>Export CSV</button>
          </form>
          {data?.placement && <ReportBreakdown report={data}/>}
          {data?.counts && <section className="panel">
            <h2>Application report</h2>
            <p>{data.total} matching applications · {data.selectedStudents} distinct selected students</p>
            <ul>{Object.entries(data.counts).map(([status, total]) => <li key={status}>{status} · {total}</li>)}</ul>
            {data.total > records.length && <p>Showing the latest {records.length} rows. Export CSV to view all matching rows.</p>}
            {records.length > 0 && <div className="table-responsive"><table className="table">
              <thead><tr>{['Student', 'Roll number', 'Department', 'Batch', 'Company', 'Drive', 'Salary LPA', 'Status'].map(name => <th key={name}>{name}</th>)}</tr></thead>
              <tbody>{records.map(record => <tr key={record.id}>{['student', 'rollNumber', 'department', 'batch', 'company', 'drive', 'salaryLpa', 'status'].map(key => <td key={key}>{record[key]}</td>)}</tr>)}</tbody>
            </table></div>}
          </section>}
        </>}
        {!['dashboard', 'reports'].includes(section) && data && <section className="panel">
          {records.length === 0 && <p>No matching records.</p>}
          {records.map(record => <article className="officer-row" key={record._id}>
            <div><strong>{record.title ?? record.name ?? record.user?.name ?? record.rollNumber ?? record.student?.user?.name ?? record.application?.student?.user?.name ?? record.round}</strong>
              <p className="text-secondary mb-1">{section === 'students' ? [record.rollNumber, record.department?.name, 'CGPA ' + record.cgpa, record.verification].join(' · ')
                : section === 'drives' ? [titlesByCompany.get(record.company), record.status, record.salaryLpa + ' LPA', new Date(record.driveDate).toLocaleDateString()].filter(Boolean).join(' · ')
                  : section === 'companies' ? [record.industry, record.contactEmail, record.archived ? 'Archived' : 'Active'].join(' · ') : applications ? [record.student?.rollNumber, record.drive?.title, record.status, record.offerResponse && 'Offer ' + record.offerResponse.toLowerCase()].filter(Boolean).join(' · ')
                    : section === 'interviews' ? [record.application?.drive?.title, record.round, new Date(record.startsAt).toLocaleString(), record.location, record.cancelledAt ? 'Cancelled' : null].filter(Boolean).join(' · ') : [record.draft ? 'Draft' : 'Published', record.priority === 'IMPORTANT' && 'Important', record.publishedAt && new Date(record.publishedAt).toLocaleDateString()].filter(Boolean).join(' / ')}</p>
              {applications && record.interviews.map(interview => <p className="small mb-1" key={interview._id}>{interview.round} · {new Date(interview.startsAt).toLocaleString()} · {interview.location}</p>)}
              {record.body && <p>{record.body}</p>}
              {record.reviewNote && <p>Review note: {record.reviewNote}</p>}</div>
            <div>
              {fields[section] && (section !== 'announcements' || record.draft) && (section !== 'drives' || ['DRAFT', 'SUBMITTED', 'APPROVED'].includes(record.status)) &&
                <button className="btn btn-link btn-sm" onClick={() => setEditor({ record })}>Edit</button>}
              {section === 'announcements' && <>
                {record.draft && <button className="btn btn-primary btn-sm" disabled={busy}
                  onClick={() => perform(() => request(path + '/' + record._id + '/publish', token, 'POST'))}>Publish</button>}
                <button className="btn btn-link btn-sm" disabled={busy} onClick={() => {
                  if (window.confirm('Archive this announcement?')) perform(() => request(path + '/' + record._id, token, 'DELETE'));
                }}>Archive</button>
              </>}
              {section === 'interviews' && !record.completedAt && <>
                <button className="btn btn-link btn-sm" onClick={() => setEditor({ record, reschedule: true })}>Reschedule</button>
                {!record.cancelledAt && <button className="btn btn-link btn-sm" disabled={busy} onClick={() => {
                  if (window.confirm('Cancel this interview?')) perform(() => request(path + '/' + record._id, token, 'DELETE'));
                }}>Cancel interview</button>}
              </>}
              {section === 'companies' && <button className="btn btn-link btn-sm" disabled={busy}
                onClick={() => perform(() => request(path + '/' + record._id + '/archive', token, 'PATCH', { archived: !record.archived }))}>{record.archived ? 'Restore' : 'Archive'}</button>}
              {section === 'students' && record.resume && <button className="btn btn-link btn-sm" disabled={busy}
                onClick={() => download('files/students/' + record._id + '/resume', 'resume-' + record.rollNumber + '.pdf')}>Download resume</button>}
              {section === 'students' && record.verification === 'PENDING' && <button className="btn btn-link btn-sm" onClick={() => setEditor({ record, review: true })}>Review</button>}
              {applications && <>
                {record.student && <button className="btn btn-link btn-sm" disabled={busy}
                  onClick={() => perform(async () => setCandidate(await request('officer/students/' + record.student._id + '/profile', token)), false)}>View profile</button>}
                {record.student?.resume && <button className="btn btn-link btn-sm" disabled={busy}
                  onClick={() => download('files/students/' + record.student._id + '/resume', 'resume-' + record.student.rollNumber + '.pdf')}>Download resume</button>}
                {record.status === 'SELECTED' && !record.offerResponse &&
                  <button className="btn btn-link btn-sm" onClick={() => setEditor({ record, offer: true })}>Edit offer</button>}
                {record.status === 'SELECTED' && record.offerPublishedAt === null &&
                  <button className="btn btn-primary btn-sm" disabled={busy}
                    onClick={() => perform(() => request(path + '/' + record._id + '/publish-offer', token, 'POST'))}>Publish offer</button>}
                {['SHORTLISTED', 'INTERVIEW_SCHEDULED'].includes(record.status) && record.drive?.rounds.length > 0 &&
                  <button className="btn btn-link btn-sm" disabled={busy} onClick={() => setEditor({ record, schedule: true })}>Schedule interview</button>}
                {(record.status === 'APPLIED' ? ['SHORTLISTED', 'REJECTED'] : ['SHORTLISTED', 'INTERVIEW_SCHEDULED'].includes(record.status) ? [...(record.interviews.some(item => !item.cancelledAt) ? ['SELECTED'] : []), 'REJECTED'] : []).map(status =>
                  <button key={status} className="btn btn-link btn-sm" disabled={busy} onClick={() => {
                    if (window.confirm('Mark this application as ' + status.toLowerCase() + '?')) {
                      perform(() => request(path + '/' + record._id + '/status', token, 'POST', { status }));
                    }
                  }}>{status === 'SHORTLISTED' ? 'Shortlist' : status === 'SELECTED' ? 'Mark selected' : 'Reject'}</button>)}
              </>}
              {section === 'drives' && <>
                {['PUBLISHED', 'CLOSED', 'COMPLETED', 'CANCELLED'].includes(record.status) &&
                  <Link className="btn btn-link btn-sm" to={'/officer/applications?drive=' + record._id}>View applicants</Link>}
                <button className="btn btn-link btn-sm" disabled={busy} onClick={() => showEligibility(record)}>Eligibility</button>
                {['DRAFT', 'SUBMITTED', 'APPROVED'].includes(record.status) &&
                  <button className="btn btn-link btn-sm" disabled={busy} onClick={() => transition(record, 'PUBLISHED')}>Publish</button>}
                {record.status === 'PUBLISHED' && <button className="btn btn-link btn-sm" disabled={busy} onClick={() => transition(record, 'CLOSED')}>Close</button>}
                {record.status === 'CLOSED' && <button className="btn btn-link btn-sm" disabled={busy} onClick={() => transition(record, 'COMPLETED')}>Complete</button>}
                {!['CANCELLED', 'COMPLETED'].includes(record.status) && <button className="btn btn-link btn-sm" disabled={busy} onClick={() => transition(record, 'CANCELLED')}>Cancel drive</button>}
              </>}
            </div>
          </article>)}
        </section>}
        {data?.limit && <Pager data={data} setPage={setPage}/>}
        {candidate && <section className="panel" aria-label="Applicant profile">
          <div className="section-heading"><h2>{candidate.user?.name ?? candidate.rollNumber}</h2>
            <button className="btn btn-outline-secondary btn-sm" onClick={() => setCandidate(null)}>Close profile</button></div>
          <dl className="cpms-applicant-details">
            <dt>Roll number</dt><dd>{candidate.rollNumber}</dd><dt>Department</dt><dd>{candidate.department?.name}</dd>
            <dt>Graduation year</dt><dd>{candidate.batch?.graduationYear}</dd><dt>CGPA</dt><dd>{candidate.cgpa}</dd>
            <dt>Backlogs</dt><dd>{candidate.backlogs}</dd><dt>Skills</dt><dd>{candidate.skills.join(', ') || 'No skills listed'}</dd>
          </dl>
          {candidate.resume && <button className="btn btn-primary btn-sm" disabled={busy}
            onClick={() => download('files/students/' + candidate._id + '/resume', 'resume-' + candidate.rollNumber + '.pdf')}>Download resume</button>}
        </section>}
        {eligibility && <section className="panel">
          <div className="section-heading"><h2>Academic eligibility · {eligibility.record.title}</h2><button className="btn btn-outline-secondary btn-sm" onClick={() => setEligibility(null)}>Close list</button></div>
          {eligibility.records.length ? <ul>{eligibility.records.map(row => <li key={row.rollNumber}>{row.name} · {row.rollNumber} · {row.eligible ? 'Eligible' : row.reasons.join('; ')}</li>)}</ul> : <p>No academic profiles.</p>}
          <Pager data={eligibility} setPage={page => showEligibility(eligibility.record, page)}/>
        </section>}
      </>;
}

function Pager({ data, setPage }) {
  return <div className="pagination-controls">
    <button className="btn btn-outline-secondary btn-sm" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</button>
    <span>Page {data.page}</span>
    <button className="btn btn-outline-secondary btn-sm" disabled={data.page * data.limit >= data.total} onClick={() => setPage(data.page + 1)}>Next</button>
  </div>;
}
