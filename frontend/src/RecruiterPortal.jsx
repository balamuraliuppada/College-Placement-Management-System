import React, { useEffect, useState } from 'react';
import { Editor, date, driveFields, field } from './PlacementEditor.jsx';

const sections = { dashboard: 'Overview', companies: 'Company profiles', drives: 'Placement drives',
  applications: 'Applicants', interviews: 'Interview calendar', announcements: 'Announcements', notifications: 'Notifications' };
const applicationStatuses = ['APPLIED', 'SHORTLISTED', 'SELECTED', 'REJECTED', 'WITHDRAWN'];
const driveStatuses = ['DRAFT', 'SUBMITTED', 'APPROVED', 'PUBLISHED', 'CLOSED', 'CANCELLED'];
const title = value => value?.toLowerCase().replaceAll('_', ' ').replace(/^./, first => first.toUpperCase());
const when = value => new Date(value).toLocaleString();

function fileData(file) {
  if (file.size > 65536) throw new Error('Choose a PNG or JPEG logo of at most 64 KB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the logo.'));
    reader.readAsDataURL(file);
  });
}

export function RecruiterPortal({ session, request, signOut }) {
  const [section, setSection] = useState('dashboard');
  const [catalog, setCatalog] = useState(null);
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({});
  const [editor, setEditor] = useState(null);
  const [candidate, setCandidate] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const token = session.accessToken;
  const path = section === 'notifications' ? 'notifications' : section === 'drives' ? 'placement/drives' : ['applications', 'interviews'].includes(section)
    ? 'recruitment/' + section : 'recruiter/' + section;

  useEffect(() => {
    let current = true;
    request('recruiter/catalog', token).then(value => { if (current) setCatalog(value); })
      .catch(err => { if (current) handleError(err); });
    return () => { current = false; };
  }, [token, revision]);

  useEffect(() => {
    let current = true;
    if (section === 'companies') return;
    request(path + '?' + new URLSearchParams({ ...filters, page }), token)
      .then(value => { if (current) setData(value); })
      .catch(err => { if (current) handleError(err); });
    return () => { current = false; };
  }, [section, path, token, filters, page, revision]);

  function handleError(err) {
    if (err.status === 401) signOut();
    else setError(err.message);
  }

  function navigate(next, criteria = {}) {
    setSection(next);
    setData(null);
    setFilters(criteria);
    setPage(1);
    setEditor(null);
    setCandidate(null);
    setError('');
    setNotice('');
  }

  async function perform(action, message, reload = true) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      if (message) setNotice(message);
      if (reload) {
        setEditor(null);
        refresh(value => value + 1);
      }
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  async function download(endpoint, filename) {
    const response = await fetch('/api/v1/' + endpoint, { headers: { Authorization: 'Bearer ' + token } });
    if (!response.ok) {
      const result = await response.json();
      throw Object.assign(new Error(result.message), { status: response.status });
    }
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function submit(body) {
    return perform(async () => {
      const id = editor.record?._id;
      if (editor.type === 'company') {
        const { logo, removeLogo, ...input } = body;
        if (logo?.size) input.logo = await fileData(logo);
        else if (removeLogo) input.logo = '';
        input.website ??= '';
        await request('recruiter/companies/' + id, token, 'PATCH', input);
      } else if (editor.type === 'drive') {
        await request('placement/drives' + (id ? '/' + id : ''), token, id ? 'PUT' : 'POST', body);
      } else {
        const base = 'recruitment/applications/' + id;
        if (editor.type === 'feedback') {
          await request(base + '/interviews/' + editor.interview._id + '/feedback', token, 'PATCH', body);
        } else {
          await request(base + '/' + (editor.type === 'interview' ? 'interviews' : 'recommendation'), token, 'POST', body);
        }
      }
    }, { company: 'Company profile saved.', drive: 'Drive draft saved.', interview: 'Interview scheduled.',
      feedback: 'Round completed and feedback saved.', recommendation: 'Result sent to the placement officer.' }[editor.type]);
  }

  function screen(record, status) {
    if (status === 'REJECTED' && !window.confirm('Reject this application at screening?')) return;
    perform(() => request('recruitment/applications/' + record._id + '/status', token, 'POST', { status }),
      status === 'SHORTLISTED' ? 'Candidate shortlisted.' : 'Application rejected.');
  }

  const companies = catalog?.companies ?? [];
  const companyNames = new Map(companies.map(company => [company._id, company.name]));
  const displayRecords = data?.records ?? (Array.isArray(data) ? data : []);
  const fields = editor && {
    company: [field('industry', 'Industry'), field('description', 'Description', 'note'), field('website', 'Website', 'url'),
      field('contactEmail', 'Recruiting email', 'email'), { ...field('logo', 'Logo (PNG or JPEG, up to 64 KB)', 'file'), accept: 'image/png,image/jpeg' },
      field('removeLogo', 'Remove existing logo', 'checkbox')],
    drive: driveFields(catalog),
    interview: [field('round', 'Selection round', 'select', (editor.record?.drive?.rounds ?? []).map(value => [value, value])),
      date('startsAt', 'Start time'), field('location', 'Location or meeting details')],
    feedback: [field('feedback', 'Interview feedback', 'textarea')],
    recommendation: [field('decision', 'Final recommendation', 'select', [['SELECTED', 'Select'], ['REJECTED', 'Reject']]),
      field('note', 'Notes for the placement officer', 'note')],
  }[editor.type];

  return <div className="portal">
    <aside><div className="brand">Placement Cell</div><p className="small text-white-50">Recruiter portal</p>
      <nav aria-label="Recruiter portal">{Object.entries(sections).map(([key, name]) =>
        <button key={key} className={key === section ? 'selected' : ''} aria-current={key === section ? 'page' : undefined} onClick={() => navigate(key)}>{name}</button>)}</nav>
    </aside>
    <div className="workspace">
      <header><span>{session.user.name} · {session.user.email}</span><button className="btn btn-outline-secondary btn-sm" onClick={signOut}>Sign out</button></header>
      <main aria-busy={busy}>
        <div className="section-heading"><h1>{sections[section]}</h1>
          {section === 'drives' && companies.length > 0 && <button className="btn btn-primary" onClick={() => setEditor({ type: 'drive' })}>New drive</button>}
          {section === 'applications' && <button className="btn btn-outline-primary" disabled={busy} onClick={() =>
            perform(() => download('recruiter/selected.csv?' + new URLSearchParams(filters.drive ? { drive: filters.drive } : {}), 'selected-candidates.csv'), null, false)}>Export selected candidates</button>}
        </div>
        {error && <p className="text-danger" role="alert">{error}</p>}
        {notice && <p className="text-success" role="status">{notice}</p>}
        {(section === 'companies' ? !catalog : !data) && !error && <p role="status">Loading…</p>}
        {editor && <Editor key={editor.type + (editor.record?._id ?? '') + (editor.interview?._id ?? '')}
          fields={fields} busy={busy} record={['company', 'drive'].includes(editor.type) ? editor.record : undefined}
          title={{ company: 'Edit company profile', drive: editor.record ? 'Edit drive draft' : 'Create drive draft',
            interview: 'Schedule interview', feedback: 'Complete interview round', recommendation: 'Submit final recommendation' }[editor.type]}
          submit={submit} cancel={() => setEditor(null)}/>}
        {section === 'dashboard' && data && <>
          {!companies.length && catalog && <p>No company has been assigned to this account. Contact the placement office.</p>}
          <div className="metrics">{[
            ['Active openings', data.openings], ['Pending approvals', data.pending], ['Total applicants', data.applicants],
            ['Shortlisted', data.counts.SHORTLISTED ?? 0], ['Scheduled interviews', data.interviews],
            ['Selected', data.counts.SELECTED ?? 0], ['Rejected', data.counts.REJECTED ?? 0],
          ].map(([name, value]) => <div className="panel metric" key={name}><span>{name}</span><strong>{value}</strong></div>)}</div>
          <section className="panel"><h2>Recruitment progress</h2>
            {applicationStatuses.map(status => <div key={status} className="mb-2">
              <span>{title(status)} · {data.counts[status] ?? 0}</span>
              <progress aria-label={title(status)} className="d-block w-100" value={data.counts[status] ?? 0} max={data.applicants || 1}/>
            </div>)}
          </section>
        </>}
        {section === 'companies' && catalog && <>
          {companies.length === 0 && <p>No company assigned.</p>}
          {companies.map(company => <article className="panel" key={company._id}>
            {company.logo && <img className="student-photo" src={company.logo} alt={company.name + ' logo'}/>}
            <h2>{company.name}</h2><p>{company.industry} · {company.contactEmail}</p>
            {company.website && <p><a href={company.website} target="_blank" rel="noreferrer">Company website</a></p>}
            <p className="student-pre">{company.description}</p>
            <button className="btn btn-outline-primary" onClick={() => setEditor({ type: 'company', record: company })}>Edit company profile</button>
          </article>)}
        </>}
        {['drives', 'applications'].includes(section) && <form key={section + (filters.drive ?? '')} className="search" onSubmit={event => {
          event.preventDefault();
          const input = Object.fromEntries([...new FormData(event.currentTarget)].filter(([, value]) => value));
          setFilters({ ...input, ...(filters.drive && { drive: filters.drive }) });
          setPage(1);
        }}>
          <input className="form-control" name="search" aria-label={section === 'drives' ? 'Search drives' : 'Search applicants'}
            placeholder={section === 'drives' ? 'Job title' : 'Name or roll number'}/>
          <select className="form-select" name="status" aria-label="Filter by status"><option value="">All statuses</option>
            {(section === 'drives' ? driveStatuses : applicationStatuses).map(value => <option key={value} value={value}>{title(value)}</option>)}</select>
          <button className="btn btn-outline-primary">Filter</button>
          {filters.drive && <button type="button" className="btn btn-outline-secondary" onClick={() => navigate('applications')}>All drives</button>}
        </form>}
        {section === 'drives' && data && <>
          {!displayRecords.length && <p>No matching drives.</p>}
          {displayRecords.map(record => <article className="panel" key={record._id}>
            <h2>{record.title}</h2><p>{companyNames.get(record.company)} · {title(record.status)} · {record.salaryLpa} LPA · {record.vacancies} vacancies</p>
            <p>{record.location} · Drive date {when(record.driveDate)}</p>
            {record.status === 'DRAFT' && record.createdBy === session.user._id && <>
              <button className="btn btn-outline-primary me-2" onClick={() => setEditor({ type: 'drive', record })}>Edit draft</button>
              <button className="btn btn-primary" disabled={busy} onClick={() =>
                perform(() => request('placement/drives/' + record._id + '/transition', token, 'POST', { status: 'SUBMITTED' }), 'Drive submitted for approval.')}>Submit for approval</button>
            </>}
            {['PUBLISHED', 'CLOSED', 'CANCELLED'].includes(record.status) && <button className="btn btn-outline-primary" onClick={() => navigate('applications', { drive: record._id })}>View applicants</button>}
          </article>)}
        </>}
        {section === 'applications' && data && <>
          {candidate && <article className="panel">
            <div className="section-heading"><h2>{candidate.profile.user?.name ?? candidate.profile.rollNumber}</h2>
              <button className="btn btn-outline-secondary btn-sm" onClick={() => setCandidate(null)}>Close profile</button></div>
            <p>{candidate.profile.rollNumber} · {candidate.profile.department?.name} · {candidate.profile.batch?.graduationYear}</p>
            <p>CGPA {candidate.profile.cgpa} · Backlogs {candidate.profile.backlogs} · SSC {candidate.profile.ssc}% · Intermediate {candidate.profile.intermediate}%</p>
            {['skills', 'certifications', 'projects', 'internships'].map(key => candidate.profile[key]?.length > 0 &&
              <p key={key}><strong>{title(key)}</strong> · {candidate.profile[key].join(', ')}</p>)}
            {candidate.profile.resume && <button className="btn btn-outline-primary" disabled={busy} onClick={() =>
              perform(() => download('files/applications/' + candidate.id + '/resume', 'resume-' + candidate.profile.rollNumber + '.pdf'), null, false)}>Download resume</button>}
          </article>}
          {!displayRecords.length && <p>No matching applications.</p>}
          {displayRecords.map(record => <article className="panel" key={record._id}>
            <h2>{record.student?.user?.name ?? record.student?.rollNumber}</h2>
            <p>{record.student?.rollNumber} · {record.drive?.title} · {title(record.status)}{record.offerResponse && ' · Offer ' + record.offerResponse.toLowerCase()}</p>
            {record.status !== 'WITHDRAWN' && <button className="btn btn-outline-primary btn-sm me-2" disabled={busy} onClick={() =>
              perform(async () => setCandidate({ id: record._id, profile: await request('recruiter/applications/' + record._id + '/candidate', token) }), null, false)}>Candidate profile</button>}
            {record.status === 'APPLIED' && <>
              <button className="btn btn-primary btn-sm me-2" disabled={busy} onClick={() => screen(record, 'SHORTLISTED')}>Shortlist</button>
              <button className="btn btn-outline-danger btn-sm" disabled={busy} onClick={() => screen(record, 'REJECTED')}>Reject at screening</button>
            </>}
            {record.status === 'SHORTLISTED' && !record.recommendation?.decision && <>
              {record.drive?.rounds?.length > 0 && <button className="btn btn-outline-primary btn-sm me-2" onClick={() => setEditor({ type: 'interview', record })}>Schedule interview</button>}
              <button className="btn btn-primary btn-sm" onClick={() => setEditor({ type: 'recommendation', record })}>Recommend result</button>
            </>}
            {record.recommendation?.decision && <p className="mt-2">Recommendation: {title(record.recommendation.decision)} · {record.recommendation.reviewedAt ? 'Approved' : 'Awaiting officer approval'}</p>}
            {record.interviews.map(interview => <div className="officer-row" key={interview._id}>
              <div><strong>{interview.round}</strong><p className="mb-1">{when(interview.startsAt)} · {interview.location} · {interview.completedAt ? 'Completed' : 'Scheduled'}</p>
                {interview.feedback && <p className="student-pre">{interview.feedback}</p>}</div>
              {!interview.completedAt && new Date(interview.startsAt) <= new Date() && record.status !== 'WITHDRAWN' &&
                <button className="btn btn-link btn-sm" onClick={() => setEditor({ type: 'feedback', record, interview })}>Complete round</button>}
            </div>)}
          </article>)}
        </>}
        {section === 'interviews' && data && <>
          {!displayRecords.length && <p>No upcoming interviews.</p>}
          {displayRecords.map(record => <article className="panel" key={record._id}><h2>{record.round}</h2>
            <p>{record.application?.student?.user?.name} · {record.application?.drive?.title}</p>
            <p>{when(record.startsAt)} · {record.location}</p></article>)}
        </>}
        {section === 'announcements' && data && <>
          {!displayRecords.length && <p>No announcements yet.</p>}
          {displayRecords.map(record => <article className="panel" key={record._id}><h2>{record.title}</h2><p className="student-pre">{record.body}</p><small>{when(record.createdAt)}</small></article>)}
        </>}
        {section === 'notifications' && data && <>
          <div className="section-heading"><p>{data.unread} unread</p><button className="btn btn-outline-primary"
            disabled={busy || !data.unread} onClick={() => perform(() => request('notifications/read-all', token, 'PATCH'))}>Mark all as read</button></div>
          {!displayRecords.length && <p>No notifications yet.</p>}
          {displayRecords.map(record => <article className="panel" key={record._id}>
            <h2>{record.title}</h2><p>{record.body}</p><small>{when(record.createdAt)}</small>
            {!record.read && <button className="btn btn-link btn-sm" disabled={busy} onClick={() =>
              perform(() => request('notifications/' + record._id + '/read', token, 'PATCH'))}>Mark as read</button>}
          </article>)}
        </>}
        {data?.limit && <div className="pagination-controls">
          <button className="btn btn-outline-secondary btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {data.page}</span>
          <button className="btn btn-outline-secondary btn-sm" disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </main>
    </div>
  </div>;
}
