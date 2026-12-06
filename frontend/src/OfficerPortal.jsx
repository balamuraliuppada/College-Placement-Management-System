import React, { useEffect, useState } from 'react';

const number = (key, title, min, max, step = 'any') => ({ key, title, type: 'number', min, max, step });
const field = (key, title, type = 'text', options = []) => ({ key, title, type, options });
const list = (key, title) => field(key, title, 'list');
const date = (key, title) => field(key, title, 'datetime-local');
const objectId = value => value?._id ?? value;
const timestampInput = value => {
  if (!value) return '';
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};
const titles = { dashboard: 'Overview', companies: 'Companies', drives: 'Placement drives', students: 'Students', announcements: 'Announcements', applications: 'Applications', interviews: 'Interview calendar', reports: 'Reports' };

function Editor({ fields, record = {}, submit, cancel, title, busy }) {
  return <form className="panel" onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const data = {};
    for (const { key, type } of fields) {
      const value = form.get(key);
      if (type === 'multi') data[key] = form.getAll(key);
      else if (type === 'number') data[key] = Number(value);
      else if (type === 'datetime-local') data[key] = new Date(value).toISOString();
      else if (type === 'note') data[key] = value;
      else if (type === 'list') data[key] = value.split(',').map(item => item.trim()).filter(Boolean);
      else if (type === 'optional-select') data[key] = value || null;
      else if (type !== 'url' || value) data[key] = value;
    }
    submit(data);
  }}>
    <h2>{title}</h2>
    <div className="metrics">{fields.map(({ key, title, type, options, ...limits }) => <label className="field" key={key}>
      <span>{title}</span>
      {['select', 'multi', 'optional-select'].includes(type) ? <select className="form-select" name={key} multiple={type === 'multi'} required={type === 'select'} defaultValue={
        type === 'multi' ? (record[key] ?? []).map(objectId) : objectId(record[key]) ?? ''
      }>
        {type !== 'multi' && <option value="">{type === 'optional-select' ? 'Unassigned' : 'Choose…'}</option>}
        {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select> : ['textarea', 'note'].includes(type) ? <textarea className="form-control" rows="4" name={key} defaultValue={record[key]} required={type !== 'note'}/>
        : <input className="form-control" name={key} type={type === 'list' ? 'text' : type} {...limits}
          required={!['list', 'url'].includes(type)}
          defaultValue={type === 'datetime-local' ? timestampInput(record[key]) : type === 'list' ? record[key]?.join(', ') : record[key]}/>}
    </label>)}</div>
    <button className="btn btn-primary" disabled={busy}>Save</button>{' '}
    <button className="btn btn-outline-secondary" type="button" onClick={cancel}>Cancel</button>
  </form>;
}

export function OfficerPortal({ session, request, signOut }) {
  const [section, setSection] = useState('dashboard');
  const [catalog, setCatalog] = useState(null);
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({});
  const [editor, setEditor] = useState(null);
  const [eligibility, setEligibility] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const token = session.accessToken;
  const path = section === 'reports' ? 'officer/reports/applications' : ['companies', 'drives'].includes(section) ? 'placement/' + section
    : ['applications', 'interviews'].includes(section) ? 'recruitment/' + section : 'officer/' + section;

  function showError(err) {
    if (err.status === 401) signOut();
    else setError(err.message);
  }
  useEffect(() => {
    let live = true;
    request('officer/catalog', token).then(value => { if (live) setCatalog(value); })
      .catch(err => { if (live) showError(err); });
    return () => { live = false; };
  }, [token, revision]);
  useEffect(() => {
    let live = true;
    const query = new URLSearchParams({ ...filters, page });
    request(path + '?' + query, token).then(value => { if (live) setData(value); })
      .catch(err => { if (live) showError(err); });
    return () => { live = false; };
  }, [path, filters, page, token, revision]);

  function navigate(next) {
    setSection(next);
    setPage(1);
    setFilters({});
    setData(null);
    setEditor(null);
    setEligibility(null);
    setError('');
  }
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
      field('recruiter', 'Assigned recruiter', 'optional-select', options(catalog?.recruiters, value => value.name + ' · ' + value.email))],
    drives: [field('company', 'Company', 'select', options(catalog?.companies, value => value.name)), field('title', 'Job title'),
      field('description', 'Job description', 'textarea'), field('location', 'Location'),
      field('employmentType', 'Employment', 'select', [['FULL_TIME', 'Full time'], ['INTERNSHIP', 'Internship'], ['CONTRACT', 'Contract']]),
      number('salaryLpa', 'Salary in INR LPA', 0, 1000), number('vacancies', 'Vacancies', 1, 10000, 1),
      field('departments', 'Eligible departments', 'multi', departments), field('batches', 'Eligible batches', 'multi', batches),
      number('minCgpa', 'Minimum CGPA', 0, 10), number('maxBacklogs', 'Maximum backlogs', 0, 100, 1),
      number('minSsc', 'Minimum SSC percentage', 0, 100), number('minIntermediate', 'Minimum intermediate percentage', 0, 100),
      list('skills', 'Required skills, comma-separated'), list('rounds', 'Selection rounds, comma-separated'),
      date('opensAt', 'Opens at'), date('deadline', 'Deadline'), date('driveDate', 'Drive date')],
    students: [field('user', 'Student account', 'select', options(editor?.record ? [editor.record.user].filter(Boolean) : editor?.accounts, value => value.name + ' · ' + value.email)),
      field('rollNumber', 'Roll number'), field('department', 'Department', 'select', departments), field('batch', 'Batch', 'select', batches),
      number('cgpa', 'CGPA', 0, 10), number('backlogs', 'Backlogs', 0, 100, 1), number('ssc', 'SSC percentage', 0, 100),
      number('intermediate', 'Intermediate percentage', 0, 100), list('skills', 'Skills, comma-separated')],
    announcements: [field('title', 'Title'), field('body', 'Announcement', 'textarea'),
      field('audience', 'Audience', 'select', [['ALL', 'Everyone'], ['STUDENT', 'Students'], ['RECRUITER', 'Recruiters']])],
  };
  const reviewFields = [field('verification', 'Decision', 'select', [['VERIFIED', 'Verify'], ['REJECTED', 'Reject']]),
    field('reviewNote', 'Review note (required for rejection)', 'note')];
  const records = data?.records ?? (Array.isArray(data) ? data : []);
  const titlesByCompany = new Map((catalog?.companies ?? []).map(record => [record._id, record.name]));

  function submit(body) {
    const id = editor.record?._id;
    return perform(async () => {
      if (editor.review) {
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

  return <div className="portal">
    <aside><div className="brand">Placement Cell</div><p className="small text-white-50">Placement office</p>
      <nav aria-label="Placement office">{Object.entries(titles).map(([key, title]) =>
        <button key={key} className={key === section ? 'selected' : ''} onClick={() => navigate(key)}>{title}</button>)}</nav>
    </aside>
    <div className="workspace">
      <header><span>{session.user.name}</span><button className="btn btn-outline-secondary btn-sm" onClick={signOut}>Sign out</button></header>
      <main>
        <div className="section-heading"><h1>{titles[section]}</h1>
          {fields[section] && catalog && <button disabled={busy} className="btn btn-primary" onClick={create}>Add record</button>}
          {['dashboard', 'reports'].includes(section) && data && <button className="btn btn-outline-primary" onClick={() => window.print()}>Print report</button>}
        </div>
        {error && <p role="alert" className="text-danger">{error}</p>}
        {!data && !error && <p role="status">Loading…</p>}
        {editor && <Editor busy={busy} key={(editor.record?._id ?? 'new') + !!editor.review} title={editor.review ? 'Review profile' : editor.schedule ? 'Schedule interview' : editor.record ? 'Edit record' : 'New record'}
          fields={editor.review ? reviewFields : editor.schedule ? [field('round', 'Selection round', 'select', editor.record.drive.rounds.map(value => [value, value])), date('startsAt', 'Start time'), field('location', 'Location or meeting details')] : fields[section]} record={editor.review ? {} : editor.record} submit={submit} cancel={() => setEditor(null)}/>}
        {section === 'dashboard' && data?.upcoming && <>
          <div className="metrics">{[['Student accounts', data.registered], ['Academic profiles', data.profiles], ['Verified profiles', data.verified], ['Active companies', data.companies], ['Published drives', data.published],
            ['Applications', data.applicationGroups.reduce((sum, row) => sum + row.count, 0)],
            ['Students selected', data.placed], ['Active verified students', data.eligiblePopulation], ['Verified student selection rate', data.selectionRate === null ? 'Unavailable' : data.selectionRate.toFixed(1) + '%']].map(([title, total]) =>
            <div className="panel metric" key={title}><span>{title}</span><strong>{total}</strong></div>)}</div>
          <section className="panel"><h2>Selected application salary packages</h2>
            {data.salary ? <p>Highest {data.salary.highest.toFixed(2)} LPA · Average {data.salary.average.toFixed(2)} LPA · Median {data.salary.median.toFixed(2)} LPA</p> : <p>No selected applications.</p>}
          </section>
          <section className="panel"><h2>Upcoming drives</h2>{data.upcoming.length ? <ul>{data.upcoming.map(row => <li key={row._id}>{row.title} · {new Date(row.driveDate).toLocaleString()}</li>)}</ul> : <p>No upcoming drives.</p>}</section>
          <section className="panel"><h2>Department verification and selections</h2>{data.departments.length ? <ul>{data.departments.map(row => <li key={row._id}>{row.name} · {row.verified} of {row.total} verified · {row.selected} selected</li>)}</ul> : <p>No academic profiles.</p>}</section>
          <section className="panel"><h2>Selected applications by company</h2>
            {data.companySelections.length ? <ul>{data.companySelections.map(row => <li key={row.name}>{row.name} · {row.count}</li>)}</ul> : <p>No selected applications.</p>}
          </section>
          <section className="panel"><h2>Monthly selections</h2>
            {data.monthlySelections.length ? <ul>{data.monthlySelections.map(row => <li key={row.month}>{row.month} · {row.count}</li>)}</ul> : <p>No selected applications.</p>}
          </section>
          <section className="panel"><h2>Recent activity</h2>{data.recentActivity.length ? <ul>{data.recentActivity.map(row => <li key={row._id}>{row.action} · {row.actorEmail}</li>)}</ul> : <p>No activity recorded.</p>}</section>
        </>}
        {['companies', 'drives', 'students', 'applications'].includes(section) && <form className="panel search" onSubmit={event => {
          event.preventDefault();
          setPage(1);
          setFilters(Object.fromEntries([...new FormData(event.currentTarget)].filter(([, value]) => value)));
        }}>
          {section !== 'applications' && <input className="form-control" name="search" aria-label="Search records" placeholder={section === 'students' ? 'Name or roll number' : 'Search records'}/>}
          {section === 'applications' && <select className="form-select" name="status" aria-label="Application status"><option value="">All statuses</option>{['APPLIED', 'SHORTLISTED', 'SELECTED', 'REJECTED', 'WITHDRAWN'].map(value => <option key={value}>{value}</option>)}</select>}
          {section === 'students' && <>
            <select className="form-select" name="department" aria-label="Department"><option value="">All departments</option>{departments.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
            <select className="form-select" name="batch" aria-label="Batch"><option value="">All batches</option>{batches.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
            <select className="form-select" name="verification" aria-label="Verification"><option value="">All decisions</option>{['PENDING', 'VERIFIED', 'REJECTED'].map(value => <option key={value}>{value}</option>)}</select>
            <input className="form-control" name="minCgpa" type="number" min="0" max="10" step="any" aria-label="Minimum CGPA" placeholder="Minimum CGPA"/>
            <input className="form-control" name="maxBacklogs" type="number" min="0" max="100" aria-label="Maximum backlogs" placeholder="Maximum backlogs"/>
          </>}
          {section === 'drives' && <select className="form-select" name="status" aria-label="Drive status"><option value="">All statuses</option>{['DRAFT', 'SUBMITTED', 'APPROVED', 'PUBLISHED', 'CLOSED', 'CANCELLED'].map(value => <option key={value}>{value}</option>)}</select>}
          <button className="btn btn-outline-primary">Filter</button>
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
            <select className="form-select" name="status" aria-label="Report status"><option value="">All statuses</option>{['APPLIED', 'SHORTLISTED', 'SELECTED', 'REJECTED', 'WITHDRAWN'].map(status => <option key={status}>{status}</option>)}</select>
            <label>Updated from<input className="form-control" name="from" type="date"/></label>
            <label>Updated through<input className="form-control" name="to" type="date"/></label>
            <button className="btn btn-primary">Run report</button>
            <button className="btn btn-outline-secondary" type="button" onClick={() => download(path + '.csv?' + new URLSearchParams(filters), 'placement-applications.csv')}>Export CSV</button>
          </form>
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
                  : section === 'companies' ? [record.industry, record.contactEmail, record.archived ? 'Archived' : 'Active'].join(' · ') : section === 'applications' ? [record.student?.rollNumber, record.drive?.title, record.status, record.offerResponse && 'Offer ' + record.offerResponse.toLowerCase()].filter(Boolean).join(' · ')
                    : section === 'interviews' ? [record.application?.drive?.title, record.round, new Date(record.startsAt).toLocaleString(), record.location].join(' · ') : record.audience}</p>
              {section === 'applications' && record.recommendation?.decision && <p className="small mb-1">Recruiter recommendation: {record.recommendation.decision}{record.recommendation.note && ' · ' + record.recommendation.note}</p>}
              {section === 'applications' && record.interviews.map(interview => <p className="small mb-1" key={interview._id}>{interview.round} · {new Date(interview.startsAt).toLocaleString()} · {interview.location}</p>)}
              {record.body && <p>{record.body}</p>}
              {record.reviewNote && <p>Review note: {record.reviewNote}</p>}</div>
            <div>
              {fields[section] && section !== 'announcements' && (section !== 'drives' || record.status === 'DRAFT') &&
                <button className="btn btn-link btn-sm" onClick={() => setEditor({ record })}>Edit</button>}
              {section === 'companies' && <button className="btn btn-link btn-sm" disabled={busy}
                onClick={() => perform(() => request(path + '/' + record._id + '/archive', token, 'PATCH', { archived: !record.archived }))}>{record.archived ? 'Restore' : 'Archive'}</button>}
              {section === 'students' && record.resume && <button className="btn btn-link btn-sm" disabled={busy}
                onClick={() => download('files/students/' + record._id + '/resume', 'resume-' + record.rollNumber + '.pdf')}>Download resume</button>}
              {section === 'students' && record.verification === 'PENDING' && <button className="btn btn-link btn-sm" onClick={() => setEditor({ record, review: true })}>Review</button>}
              {section === 'applications' && <>
                {record.status === 'SHORTLISTED' && record.recommendation?.decision &&
                  <button className="btn btn-link btn-sm" disabled={busy} onClick={() => {
                    if (window.confirm('Approve the recruiter’s final result?')) {
                      perform(() => request(path + '/' + record._id + '/approve-result', token, 'POST'));
                    }
                  }}>Approve result</button>}
                {record.status === 'SHORTLISTED' && record.drive?.rounds.length > 0 &&
                  <button className="btn btn-link btn-sm" disabled={busy} onClick={() => setEditor({ record, schedule: true })}>Schedule interview</button>}
                {(record.status === 'APPLIED' ? ['SHORTLISTED', 'REJECTED'] : []).map(status =>
                  <button key={status} className="btn btn-link btn-sm" disabled={busy} onClick={() => {
                    if (window.confirm('Mark this application as ' + status.toLowerCase() + '?')) {
                      perform(() => request(path + '/' + record._id + '/status', token, 'POST', { status }));
                    }
                  }}>{status === 'SHORTLISTED' ? 'Shortlist' : 'Reject'}</button>)}
              </>}
              {section === 'drives' && <>
                <button className="btn btn-link btn-sm" disabled={busy} onClick={() => showEligibility(record)}>Eligibility</button>
                {record.status === 'SUBMITTED' && <button className="btn btn-link btn-sm" disabled={busy} onClick={() => transition(record, 'APPROVED')}>Approve</button>}
                {(record.status === 'APPROVED' || (record.status === 'DRAFT' && record.createdBy === session.user._id)) &&
                  <button className="btn btn-link btn-sm" disabled={busy} onClick={() => transition(record, 'PUBLISHED')}>Publish</button>}
                {record.status === 'PUBLISHED' && <button className="btn btn-link btn-sm" disabled={busy} onClick={() => transition(record, 'CLOSED')}>Close</button>}
                {!['CANCELLED', 'CLOSED'].includes(record.status) && <button className="btn btn-link btn-sm" disabled={busy} onClick={() => transition(record, 'CANCELLED')}>Cancel drive</button>}
              </>}
            </div>
          </article>)}
        </section>}
        {data?.limit && <Pager data={data} setPage={setPage}/>}
        {eligibility && <section className="panel">
          <div className="section-heading"><h2>Academic eligibility · {eligibility.record.title}</h2><button className="btn btn-outline-secondary btn-sm" onClick={() => setEligibility(null)}>Close list</button></div>
          {eligibility.records.length ? <ul>{eligibility.records.map(row => <li key={row.rollNumber}>{row.name} · {row.rollNumber} · {row.eligible ? 'Eligible' : row.reasons.join('; ')}</li>)}</ul> : <p>No academic profiles.</p>}
          <Pager data={eligibility} setPage={page => showEligibility(eligibility.record, page)}/>
        </section>}
      </main>
    </div>
  </div>;
}

function Pager({ data, setPage }) {
  return <div className="pagination-controls">
    <button className="btn btn-outline-secondary btn-sm" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</button>
    <span>Page {data.page}</span>
    <button className="btn btn-outline-secondary btn-sm" disabled={data.page * data.limit >= data.total} onClick={() => setPage(data.page + 1)}>Next</button>
  </div>;
}
