import { Link } from 'react-router-dom';
import { Icon } from './PlacementUI.jsx';
import { ConfirmDialog, Feedback, Loading } from './PlacementUI.jsx';
import React, { useEffect, useState } from 'react';

export const studentPages = {
  dashboard: 'Overview', profile: 'My profile', opportunities: 'Opportunities',
  applications: 'Applications', offers: 'Offers', calendar: 'Calendar', announcements: 'Announcements',
  notifications: 'Notifications', settings: 'Account settings',
};
const statusLabels = {
  ALREADY_APPLIED: 'Already applied', NOT_OPEN: 'Applications not open',
  CLOSED: 'Applications closed', PROFILE_REQUIRED: 'Profile required',
  VERIFICATION_PENDING: 'Profile verification pending', NOT_ELIGIBLE: 'Not eligible', ELIGIBLE: 'Eligible',
};
const label = value => value?.toLowerCase().replaceAll('_', ' ').replace(/^./, first => first.toUpperCase());
const when = value => value ? new Date(value).toLocaleString() : '';
const idOf = value => value?._id ?? value;
const listFields = ['skills', 'certifications', 'projects', 'internships'];
const numericFields = ['cgpa', 'ssc', 'intermediate', 'backlogs'];

async function transfer(path, token, { method = 'GET', body } = {}) {
  const response = await fetch('/api/v1/' + path, { method, body, headers: { Authorization: 'Bearer ' + token } });
  if (!response.ok) {
    const error = await response.json();
    throw Object.assign(new Error(error.message), { status: response.status });
  }
  return response;
}

function Profile({ data, catalog, picture, perform, request, token }) {
  async function save(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const file = fields.get('photo');
    const removePhoto = fields.has('removePhoto');
    fields.delete('photo');
    fields.delete('removePhoto');
    const body = Object.fromEntries(fields);
    for (const key of listFields) body[key] = body[key].split('\n').map(value => value.trim()).filter(Boolean);
    for (const key of numericFields) body[key] = Number(body[key]);
    await perform(async () => {
      if (file?.size) {
        if (file.size > 65536) throw new Error('Choose a photograph of at most 64 KB.');
        body.photo = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Could not read your photograph.'));
          reader.readAsDataURL(file);
        });
      } else if (removePhoto) {
        body.photo = '';
      }
      await request('student/profile', token, 'PUT', body);
    }, 'Profile saved.');
  }

  function upload(event) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    perform(() => transfer('files/me/resume', token, { method: 'PUT', body }), 'Resume saved.');
  }

  async function download() {
    const response = await transfer('files/me/resume', token);
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'resume.pdf';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const departments = [...catalog.departments];
  const batches = [...catalog.batches];
  if (data?.department && !departments.some(value => value._id === data.department._id)) departments.push(data.department);
  if (data?.batch && !batches.some(value => value._id === data.batch._id)) batches.push(data.batch);

  return <>
    <section className="panel">
      <h2>Academic and contact information</h2>
      {picture && <img src={picture} alt="Your profile photograph" className="student-photo"/>}
      {data?.verification && <p>Verification: <strong>{label(data.verification)}</strong>{data.reviewNote && <> · {data.reviewNote}</>}</p>}
      <p className="text-secondary">Changing academic details sends your profile back for verification.</p>
      <form onSubmit={save}>
        <div className="student-form-grid">
          <label className="field"><span>Roll number</span><input className="form-control" name="rollNumber" required defaultValue={data?.rollNumber}/></label>
          <label className="field"><span>Phone</span><input className="form-control" name="phone" type="tel" required defaultValue={data?.phone}/></label>
          <label className="field"><span>Department</span><select className="form-select" name="department" required defaultValue={idOf(data?.department) ?? ''}>
            <option value="">Choose a department</option>{departments.map(value => <option key={value._id} value={value._id}>{value.code} · {value.name}</option>)}
          </select></label>
          <label className="field"><span>Academic batch</span><select className="form-select" name="batch" required defaultValue={idOf(data?.batch) ?? ''}>
            <option value="">Choose a batch</option>{batches.map(value => <option key={value._id} value={value._id}>{value.admissionYear}–{value.graduationYear}</option>)}
          </select></label>
          {[[ 'cgpa', 'B.Tech CGPA', 10 ], [ 'backlogs', 'Active backlogs', 100 ], [ 'ssc', 'SSC percentage', 100 ],
            [ 'intermediate', 'Intermediate or diploma percentage', 100 ]].map(([key, title, max]) =>
            <label key={key} className="field"><span>{title}</span><input className="form-control" name={key} required
              type="number" min="0" max={max} step={key === 'backlogs' ? 1 : 'any'} defaultValue={data?.[key]}/></label>)}
          {listFields.map(key => <label key={key} className="field"><span>{label(key)} (one per line)</span>
            <textarea name={key} rows="3" className="form-control" defaultValue={data?.[key]?.join('\n')}/></label>)}
          {[['github', 'GitHub'], ['linkedin', 'LinkedIn']].map(([key, title]) => <label className="field" key={key}><span>{title} profile</span>
            <input className="form-control" name={key} type="url" defaultValue={data?.[key]}/></label>)}
          <label className="field"><span>Photograph (PNG or JPEG, up to 64 KB)</span><input className="form-control" name="photo" type="file" accept="image/png,image/jpeg"/></label>
          {picture && <label className="field"><span>Remove photograph</span><input type="checkbox" name="removePhoto" className="form-check-input"/></label>}
        </div>
        <button className="btn btn-primary">Save profile</button>
      </form>
    </section>
    {data && <section className="panel">
      <h2>Resume</h2>
      <p>{data.resume ? 'PDF saved ' + when(data.resume.uploadedAt) : 'No resume uploaded.'}</p>
      <form onSubmit={upload}><label className="field"><span>PDF resume (up to 5 MB)</span>
        <input className="form-control" type="file" name="resume" accept="application/pdf" required/></label>
        <button className="btn btn-primary">{data.resume ? 'Replace resume' : 'Upload resume'}</button></form>
      {data.resume && <div className="mt-3">
        <button className="btn btn-outline-primary me-2" onClick={() => perform(download, null, false)}>Download PDF</button>
        <button className="btn btn-outline-danger" onClick={() => {
          if (window.confirm('Remove your resume?')) perform(() => transfer('files/me/resume', token, { method: 'DELETE' }), 'Resume removed.');
        }}>Remove</button>
      </div>}
    </section>}
  </>;
}

function Announcements({ records }) {
  return records.length ? records.map(record => <article className="panel" key={record._id}>
    <h2>{record.title}</h2><p className="student-pre">{record.body}</p><small>{when(record.createdAt)}</small>
  </article>) : <p>No announcements yet.</p>;
}

function Interviews({ records }) {
  return records.length ? <ul>{records.map(record => <li key={record._id}>{record.round} · {when(record.startsAt)} · {record.location}{record.completedAt && ' · Completed'}</li>)}</ul>
    : <p>No interviews scheduled.</p>;
}

function Applications({ data, section, act }) {
  if (!data.records.length) return <p>{section === 'offers' ? 'No approved offers yet.' : 'No applications yet.'}</p>;
  return data.records.map(record => <article className="panel" key={record._id}>
    <h2>{record.drive?.title ?? 'Placement drive'}</h2>
    <p>{record.drive?.company?.name} · <strong>{label(record.status)}</strong></p>
    {section === 'applications' && <>
      <ol className="student-timeline">
        {(record.history?.length ? record.history : [{ status: record.status, at: record.updatedAt }]).map((entry, index) =>
          <li key={index}><strong>{label(entry.status)}</strong> <span>{when(entry.at)}</span></li>)}
      </ol>
      {record.drive?.rounds?.length > 0 && <p>Selection rounds: {record.drive.rounds.join(' · ')}</p>}
      <Interviews records={record.interviews}/>
      {record.status === 'APPLIED' && record.drive?.status === 'PUBLISHED' && new Date(record.drive.deadline) > new Date() &&
        <button className="btn btn-outline-danger" onClick={() => act(record, 'withdraw')}>Withdraw application</button>}
    </>}
    {section === 'offers' && <>
      <p>{record.drive?.salaryLpa} LPA · {record.offerResponse ? label(record.offerResponse) : 'Awaiting your response'}</p>
      {record.offerRespondedAt && <p>Responded {when(record.offerRespondedAt)}</p>}
      {!record.offerResponse && <>
        <button className="btn btn-primary me-2" onClick={() => act(record, 'offer', 'ACCEPTED')}>Accept offer</button>
        <button className="btn btn-outline-danger" onClick={() => act(record, 'offer', 'DECLINED')}>Decline offer</button>
      </>}
    </>}
  </article>);
}

export function StudentPortal({ session, request, signOut, updateUser, section }) {
  const [data, setData] = useState(undefined);
  const [catalog, setCatalog] = useState(null);
  const [picture, setPicture] = useState('');
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({});
  const [revision, refresh] = useState(0);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const token = session.accessToken;

  useEffect(() => {
    let live = true;
    if (section === 'settings') return;
    const query = new URLSearchParams({ ...filters, page });
    const path = section === 'notifications' ? 'notifications' : 'student/' + (section === 'offers' ? 'applications' : section);
    if (section === 'offers') query.set('status', 'SELECTED');
    const loads = [request(path + '?' + query, token)];
    if (section === 'profile') loads.push(request('student/catalog', token), request('student/photo', token));
    Promise.all(loads).then(([result, nextCatalog, nextPhoto]) => {
      if (!live) return;
      setData(result);
      if (nextCatalog) { setCatalog(nextCatalog); setPicture(nextPhoto); }
    }).catch(err => {
      if (!live) return;
      if (err.status === 401) signOut();
      else setError(err.message);
    });
    return () => { live = false; };
  }, [section, page, filters, revision, token, request, signOut]);


  async function perform(operation, success, reload = true) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await operation();
      if (success) setMessage(success);
      if (reload) refresh(value => value + 1);
    } catch (err) {
      if (err.status === 401) signOut();
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function act(record, action, response) {
    const prompt = action === 'withdraw' ? 'Withdraw this application?' : label(response) + ' this offer?';
    const withdraw = action === 'withdraw';
    setConfirmation({ prompt, title: withdraw ? 'Withdraw application' : 'Respond to offer',
      label: withdraw ? 'Withdraw application' : response === 'ACCEPTED' ? 'Accept offer' : 'Decline offer',
      run: () => perform(() => request('student/applications/' + record._id + '/' + action, token, 'POST',
        response ? { response } : undefined), withdraw ? 'Application withdrawn.' : 'Offer response saved.'),
    });
  }

  const groups = Object.fromEntries(data?.groups?.map(group => [group._id, group.count]) ?? []);
  return <>
        <div className="section-heading"><h1>{studentPages[section]}</h1></div>
        <Feedback error>{error}</Feedback>
        <Feedback>{message}</Feedback>
        {confirmation && <ConfirmDialog title={confirmation.title} label={confirmation.label}
          onCancel={() => setConfirmation(null)} onConfirm={() => {
            setConfirmation(null);
            void confirmation.run();
          }}>{confirmation.prompt}</ConfirmDialog>}
        {section !== 'settings' && data === undefined && !error && <Loading/>}
        {section === 'dashboard' && data && <>
          <section className="panel student-welcome">
            <div className="section-heading"><div><h2>Welcome, {session.user.name}</h2>
              <p className="mb-0">Review your applications, interviews and upcoming drives.</p></div>
              <Link to="/student/opportunities" className="btn btn-light">Browse opportunities <Icon name="arrow" size={16}/></Link></div>
          </section>
          <div className="metrics">{[
            ['Profile completion', data.complete + '%'], ['Verification', label(data.verification)],
            ['Eligible opportunities', data.eligible], ['Applications', Object.values(groups).reduce((sum, count) => sum + count, 0)],
            ['Shortlisted', groups.SHORTLISTED ?? 0], ['Selected', groups.SELECTED ?? 0], ['Unread notifications', data.unread], ['Placement status', data.accepted ? 'Offer accepted' : 'No accepted offer'],
          ].map(([title, value]) => <div className="panel metric" key={title}><span>{title}</span><strong>{value}</strong>
            {title === 'Profile completion' && <progress className="student-progress" aria-label="Academic profile completion" max="100" value={data.complete}/>}</div>)}</div>
          <section className="panel"><h2>Upcoming interviews</h2><Interviews records={data.upcoming}/></section>
          <section className="panel"><h2>Upcoming placement drives</h2>{data.upcomingDrives.length ?
            <ul>{data.upcomingDrives.map(record => <li key={record._id}>{record.title} · {when(record.driveDate)}</li>)}</ul> : <p>No upcoming drives.</p>}</section>
          <h2>Recent announcements</h2><Announcements records={data.announcements}/>
        </>}
        {section === 'profile' && data !== undefined && catalog &&
          <Profile key={(data?.updatedAt ?? 'new') + (data?.resume?.uploadedAt ?? '')} data={data} catalog={catalog} picture={picture} perform={perform} request={request} token={token}/>}
        {section === 'opportunities' && <>
          <form className="search" onSubmit={event => {
            event.preventDefault();
            setPage(1);
            setFilters(Object.fromEntries([...new FormData(event.currentTarget)].filter(([, value]) => value)));
          }}>
            <input className="form-control" name="search" aria-label="Search opportunities" placeholder="Company or job title"/>
            <select className="form-select" name="employmentType" aria-label="Employment type"><option value="">All employment types</option>
              {['FULL_TIME', 'INTERNSHIP', 'CONTRACT'].map(value => <option key={value} value={value}>{label(value)}</option>)}</select>
            <button className="btn btn-outline-primary">Search</button>
          </form>
          {data?.records.length === 0 && <p>No matching opportunities.</p>}
          <div className="student-job-grid">{data?.records.map(record => <article className="panel student-job" key={record._id}>
            <div className="job-heading"><span className="role-icon"><Icon name="briefcase"/></span><div>
              <p className="text-secondary mb-1">{record.company?.name}</p><h2>{record.title}</h2></div></div>
            <p>{record.location} · {label(record.employmentType)}</p>
            <p><strong>₹{record.salaryLpa} LPA</strong> · Deadline {when(record.deadline)}</p>
            <p><span className={'badge ' + (record.eligibility.status === 'ELIGIBLE' ? 'text-bg-success' : 'text-bg-secondary')}>{statusLabels[record.eligibility.status]}</span></p>
            {record.eligibility.reasons.length > 0 && <ul>{record.eligibility.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
            <details className="mb-3"><summary>Job details and eligibility</summary>
              <p className="student-pre">{record.description}</p>
              <p>Minimum CGPA {record.minCgpa} · Maximum backlogs {record.maxBacklogs} · Minimum SSC {record.minSsc}% · Minimum intermediate {record.minIntermediate}%</p>
              <p>Departments: {record.departments.map(value => value.name).join(', ') || 'All'} · Batches: {record.batches.map(value => value.admissionYear + '–' + value.graduationYear).join(', ') || 'All'}</p>
              <p>Skills: {record.skills.join(', ') || 'No specific requirements'} · Rounds: {record.rounds.join(', ') || 'To be confirmed'}</p>
            </details>
            <button className="btn btn-primary" disabled={busy || record.eligibility.status !== 'ELIGIBLE'} onClick={() =>
              perform(() => request('recruitment/drives/' + record._id + '/apply', token, 'POST'), 'Application submitted.')}>Apply</button>
          </article>)}</div>
        </>}
        {['applications', 'offers'].includes(section) && data && <Applications data={data} section={section} act={act}/>}
        {section === 'calendar' && data && <>
          <section className="panel"><h2>My interviews</h2><Interviews records={data.interviews}/></section>
          <section className="panel"><h2>Placement drives</h2>{data.drives.length ?
            <ul>{data.drives.map(record => <li key={record._id}>{record.title} · {when(record.driveDate)}</li>)}</ul> : <p>No upcoming drives.</p>}</section>
        </>}
        {section === 'announcements' && data && <Announcements records={data}/>}
        {section === 'notifications' && data && <>
          <div className="section-heading"><p>{data.unread} unread</p>
            <button className="btn btn-outline-primary" disabled={busy || !data.unread} onClick={() =>
              perform(() => request('notifications/read-all', token, 'PATCH'), 'Notifications marked as read.')}>Mark all as read</button></div>
          {data.records.length === 0 && <p>No notifications yet.</p>}
          {data.records.map(record => <article className="panel" key={record._id}><h2>{record.title}</h2><p>{record.body}</p>
            <small>{when(record.createdAt)}</small>
            {!record.read && <button className="btn btn-link btn-sm" onClick={() => perform(() => request('notifications/' + record._id + '/read', token, 'PATCH'))}>Mark as read</button>}
          </article>)}
        </>}
        {section === 'settings' && <section className="panel">
          <h2>Account</h2><p>{session.user.email}</p>
          <form onSubmit={event => {
            event.preventDefault();
            const body = Object.fromEntries(new FormData(event.currentTarget));
            perform(async () => updateUser(await request('student/account', token, 'PATCH', body)), 'Account updated.', false);
          }}>
            <label className="field"><span>Full name</span><input className="form-control" name="name" required defaultValue={session.user.name}/></label>
            <button className="btn btn-outline-primary" disabled={busy}>Save name</button>
          </form>
          <hr/><h2>Change password</h2>
          <form onSubmit={event => {
            event.preventDefault();
            const body = Object.fromEntries(new FormData(event.currentTarget));
            perform(async () => { await request('student/password', token, 'POST', body); signOut(); }, null, false);
          }}>
            <label className="field"><span>Current password</span><input className="form-control" type="password" name="currentPassword" autoComplete="current-password" required/></label>
            <label className="field"><span>New password (minimum 10 characters)</span><input className="form-control" type="password" name="newPassword" autoComplete="new-password" minLength="10" required/></label>
            <button className="btn btn-primary" disabled={busy}>Change password and sign out</button>
          </form>
        </section>}
        {data?.limit && <div className="pagination-controls">
          <button className="btn btn-outline-secondary btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {data.page}</span>
          <button className="btn btn-outline-secondary btn-sm" disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </>;
}
