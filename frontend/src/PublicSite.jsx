import React, { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';

const pages = { '/home': 'Home', '/about': 'About', '/statistics': 'Statistics', '/companies': 'Companies',
  '/process': 'Placement process', '/contact': 'Contact' };
const steps = [
  ['Build your profile', 'Create a student account and submit your academic details and resume.'],
  ['Get verified', 'The placement office reviews your profile and eligibility.'],
  ['Apply and interview', 'Browse published drives, apply when eligible, and follow your interview schedule.'],
  ['Review your offer', 'The placement office approves final results before offers appear in your account.'],
];
const labels = { activeStudents: 'Active student accounts', departments: 'Active departments', recruitingCompanies: 'Companies with published drives',
  selectedStudents: 'Students selected', acceptedStudents: 'Students who accepted an offer' };

export function isPublicSitePath(path) { return Object.hasOwn(pages, path); }

export function PublicSite({ path, themeControl, request }) {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    setError(false);
    request('public/overview').then(data => { if (current) setOverview(data); })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [request, attempt]);
  const isHome = path === '/home';
  const stats = <section className="panel"><h2>Placement statistics</h2>
    {overview ? <div className="metrics">{Object.entries(overview.statistics).map(([key, value]) =>
      <div className="panel metric" key={key}><span>{labels[key]}</span><strong>{value}</strong></div>)}</div> : <p>Placement figures are loading.</p>}
  </section>;
  const companies = <section className="panel"><h2>Recruiting companies</h2>
    {overview?.companies.length ? <ul>{overview.companies.map(company => <li key={company._id}>{company.name} · {company.industry}</li>)}</ul> : <p>No companies with published drives.</p>}
  </section>;
  const process = <section className="panel"><h2>Placement process</h2>
    <ol>{steps.map(([title, explanation]) => <li key={title}><strong>{title}</strong><p>{explanation}</p></li>)}</ol>
  </section>;
  const contact = <section className="panel"><h2>Contact the placement cell</h2>
    {overview?.college.contactEmail ? <a href={'mailto:' + overview.college.contactEmail}>{overview.college.contactEmail}</a> :
      <p>Contact details will appear once the placement office publishes them.</p>}
  </section>;
  return <div className="container public-site">
    {themeControl}
    <header className="public-nav">
      <Link className="fw-bold" to="/home">Placement Cell</Link>
      <nav aria-label="Public website">{Object.entries(pages).map(([url, label]) => <NavLink to={url} key={url}>{label}</NavLink>)}</nav>
      <Link className="btn btn-outline-primary" to="/">Sign in</Link>
    </header>
    <main>
      {error && <p role="alert">Placement information could not be loaded. <button className="btn btn-link" onClick={() => retry(value => value + 1)}>Retry</button></p>}
      {overview?.sampleData && <p className="alert alert-warning">Statistics include synthetic demonstration records. Companies marked Synthetic are fictional.</p>}
      {isHome && <section className="public-hero">
        <h1>{overview?.college.name ?? 'College Placement Cell'}</h1>
        <p>Find campus opportunities, follow your applications, and coordinate recruitment with the placement office.</p>
        <div className="d-flex flex-wrap gap-2"><Link className="btn btn-primary" to="/register">Register as a student</Link>
          <Link className="btn btn-outline-light" to="/">Recruiter sign-in</Link></div>
      </section>}
      {path === '/about' && <section className="panel"><h1>About the placement cell</h1><p>The placement cell coordinates company visits, verifies student eligibility, and oversees selection and offers.</p></section>}
      {(isHome || path === '/statistics') && stats}
      {(isHome || path === '/companies') && companies}
      {isHome && <section className="panel"><h2>Upcoming published drives</h2>
        {overview?.upcoming.length ? <ul>{overview.upcoming.map(drive => <li key={drive._id}>{drive.title} · {drive.company} · {new Date(drive.driveDate).toLocaleDateString()}</li>)}</ul> : <p>No upcoming drives are published.</p>}
      </section>}
      {(isHome || path === '/process') && process}
      {isHome && <section className="panel"><h2>Frequently asked questions</h2>
        <details><summary>When can I apply?</summary><p>Apply during the published application window after the placement office verifies your profile and you meet the drive criteria.</p></details>
        <details><summary>How do recruiters get an account?</summary><p>The college administrator creates the account and a placement officer assigns the company.</p></details>
      </section>}
      {(isHome || path === '/contact') && contact}
    </main>
    <footer className="border-top py-3"><Link to="/contact">Placement cell contact</Link> · <Link to="/process">Placement process</Link></footer>
  </div>;
}
