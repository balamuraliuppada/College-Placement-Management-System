import React, { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Brand, Icon, Loading, PlacementVisual } from './PlacementUI.jsx';

const pages = { '/': 'Home', '/about': 'About', '/statistics': 'Statistics', '/companies': 'Companies',
  '/process': 'Placement process', '/contact': 'Contact' };
const steps = [
  ['cap', 'Build your profile', 'Create a student account and submit your academic details and resume.'],
  ['shield', 'Get verified', 'The placement office reviews your profile and eligibility.'],
  ['calendar', 'Apply and interview', 'Browse published drives, apply when eligible, and follow your interview schedule.'],
  ['file', 'Review your offer', 'The placement office approves final results before offers appear in your account.'],
];
const stats = {
  activeStudents: ['people', 'Active student accounts'],
  departments: ['building', 'Active departments'],
  recruitingCompanies: ['briefcase', 'Companies with published drives'],
  selectedStudents: ['shield', 'Students selected'],
  acceptedStudents: ['cap', 'Students who accepted an offer'],
};

export function isPublicSitePath(path) { return path === '/home' || Object.hasOwn(pages, path); }

export function PublicSite({ path, themeControl, request }) {
  const home = path === '/' || path === '/home';
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const [menuPath, setMenuPath] = useState(null);
  useEffect(() => {
    let current = true;
    setError(false);
    request('public/overview').then(data => { if (current) setOverview(data); })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [request, attempt]);
  const college = overview?.college.name ?? 'College Placement Cell';
  const Heading = home ? 'h2' : 'h1';
  const pending = !overview && !error;
  return <div className="public-site">
    <a className="visually-hidden-focusable skip-link" href="#public-content">Skip to main content</a>
    <header className="public-nav">
      <Brand name={college}/>
      <nav id="public-navigation" aria-label="Public website" className={menuPath === path ? 'expanded' : ''}>
        {Object.entries(pages).map(([url, label]) => <NavLink end to={url} key={url} onClick={() => setMenuPath(null)}
          aria-current={url === '/' && home ? 'page' : undefined} className={url === '/' && home ? 'active' : undefined}>{label}</NavLink>)}
      </nav>
      <div className="public-controls">{themeControl}
        <button className="btn btn-outline-secondary public-menu" type="button" aria-label="Toggle public navigation"
          aria-controls="public-navigation" aria-expanded={menuPath === path} onClick={() => setMenuPath(menuPath === path ? null : path)}><Icon name="menu"/></button>
        <Link className="btn btn-primary" to="/login">Portal Login</Link>
      </div>
    </header>
    <main id="public-content">
      {home && <section className="public-hero">
        <div><p className="hero-label"><Icon name="cap" size={17}/> Campus recruitment</p>
          <h1>{college}</h1>
          <p>Discover campus opportunities, prepare for interviews and follow your placement journey.</p>
          <div className="d-flex flex-wrap gap-2">
            <a className="btn btn-light" href="#opportunities">Explore Opportunities <Icon name="arrow" size={17}/></a>
            <Link className="btn btn-outline-light" to="/login">Portal Login</Link>
          </div>
        </div>
        <PlacementVisual/>
      </section>}
      {error && <div role="alert" className="alert alert-danger">Placement information could not be loaded.
        <button className="btn btn-link" onClick={() => retry(value => value + 1)}>Retry</button></div>}
      {overview?.sampleData && <p className="alert alert-warning">Statistics include synthetic demonstration records. Companies marked Synthetic are fictional.</p>}
      {(home || path === '/statistics') && <section className="public-section">
        <Heading>Placement statistics</Heading>
        {pending && <Loading label="Loading placement statistics"/>}
        {overview && <div className="public-metrics">{Object.entries(stats).map(([key, [icon, label]]) =>
          <div className="panel public-metric" key={key}><span className="role-icon"><Icon name={icon}/></span>
            <strong>{overview.statistics[key].toLocaleString('en-IN')}</strong><span>{label}</span></div>)}</div>}
      </section>}
      {home && <section id="opportunities" className="public-section">
        <h2>Upcoming placement drives</h2>
        {pending && <Loading label="Loading placement drives"/>}
        {overview && (overview.upcoming.length ? <div className="public-card-grid">{overview.upcoming.map(drive =>
          <article className="panel public-record" key={drive._id}><span className="role-icon"><Icon name="briefcase"/></span>
            <div><h3>{drive.title}</h3><p>{drive.company} · {drive.location}</p>
              <p className="small">Drive date <time dateTime={drive.driveDate}>{new Date(drive.driveDate).toLocaleDateString('en-IN')}</time></p></div></article>)}</div>
          : <p className="text-secondary">No upcoming drives are published.</p>)}
        <Link to="/login/student" className="btn btn-outline-primary mt-3">Open student portal <Icon name="arrow" size={17}/></Link>
      </section>}
      {(home || path === '/companies') && <section className="public-section">
        <Heading>Recruiting companies</Heading>
        {pending && <Loading label="Loading recruiting companies"/>}
        {overview && (overview.companies.length ? <div className="public-card-grid">{overview.companies.map(company =>
          <article className="panel public-record" key={company._id}>
            <span className="role-icon company-mark">{company.logo ? <img src={company.logo} alt=""/> : <Icon name="building"/>}</span>
            <div><h3>{company.name}</h3><p>{company.industry}</p></div>
          </article>)}</div> : <p className="text-secondary">No companies have published drives.</p>)}
      </section>}
      {(home || path === '/process') && <section className="public-section">
        <Heading>Placement process</Heading>
        <ol className="public-steps">{steps.map(([icon, title, explanation]) => <li key={title}>
          <span className="role-icon"><Icon name={icon}/></span><h3>{title}</h3><p>{explanation}</p>
        </li>)}</ol>
      </section>}
      {(home || path === '/about') && <section className="public-section panel">
        <Heading>About the placement cell</Heading>
        <p className="mb-0">The placement cell coordinates employer visits, verifies student eligibility, and oversees selection and offers.</p>
      </section>}
      {home && <section className="public-section panel"><h2>Frequently asked questions</h2>
        <details><summary>When can I apply?</summary><p>Apply during the published application window after the placement office verifies your profile and you meet the drive criteria.</p></details>
        <details><summary>How do recruiters get an account?</summary><p>The college administrator creates the account and a placement officer assigns the company.</p></details>
      </section>}
      {(home || path === '/contact') && <section className="public-section panel">
        <Heading>Contact the placement cell</Heading>
        {pending && <Loading label="Loading contact details"/>}
        {overview && (overview.college.contactEmail ? <a href={'mailto:' + overview.college.contactEmail}>{overview.college.contactEmail}</a>
          : <p className="mb-0">Contact details will appear once the placement office publishes them.</p>)}
      </section>}
    </main>
    <footer className="public-footer"><Brand name={college}/><div><Link to="/contact">Contact</Link><Link to="/process">Placement process</Link><Link to="/login">Portal Login</Link></div></footer>
  </div>;
}
