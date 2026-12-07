import React, { useEffect, useState } from 'react';
import { ArrowRight, Bell, BriefcaseBusiness, Building2, CalendarDays, CircleCheck, ClipboardCheck,
  GraduationCap, Menu, Percent, ShieldCheck, UserRound, UsersRound, X } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import { Loading } from './PlacementUI.jsx';
import campusPhoto from './assets/cpms-campus.jpg';
import { ReportChart } from './ReportChart.jsx';
import './public-site.css';

const navigation = [
  ['/', 'Home'], ['/about', 'About'], ['/statistics', 'Placement Statistics'],
  ['/companies', 'Recruiting Companies'], ['/contact', 'Contact'],
];
const publicPaths = new Set([...navigation.map(([url]) => url), '/home', '/process', '/contact']);
const steps = [
  [UserRound, 'Complete your student profile', 'Sign in with your college placement account and submit your academic details and résumé for verification.'],
  [Bell, 'Get notified and apply', 'The placement officer publishes new drives. Check your student notifications and apply for eligible opportunities.'],
  [ClipboardCheck, 'Attend interviews and assessments', 'Follow your schedule and complete each scheduled recruitment round.'],
  [CircleCheck, 'Review your placement offer', 'The placement officer approves offers. Review and respond to your offer in the student portal.'],
];
const metrics = [
  ['activeStudents', UsersRound, 'Active students'],
  ['recruitingCompanies', Building2, 'Recruiting companies'],
  ['departments', GraduationCap, 'Departments'],
  ['placementDrives', CalendarDays, 'Placement drives'],
  ['selectedStudents', ClipboardCheck, 'Students selected'],
  ['placementPercentage', Percent, 'Verified student selection rate', '%'],
];
const roles = [
  ['admin', ShieldCheck, 'Administrator', 'Create, review, update and deactivate student and placement officer accounts.'],
  ['officer', ClipboardCheck, 'Placement Officer', 'Publish opportunities, notify students and approve placement offers.'],
  ['student', GraduationCap, 'Student', 'Check placement notifications, apply for drives and respond to offers.'],
];
const numbers = new Intl.NumberFormat('en-IN');
const count = value => Number.isFinite(value) && value >= 0;

export function isPublicSitePath(path) { return publicPaths.has(path); }

function Brand({ college }) {
  return <Link to="/" className="placement-brand">
    <span className="placement-brand-icon"><GraduationCap aria-hidden="true" size={23}/></span>
    <span><strong>CPMS</strong><small>{college}</small></span>
  </Link>;
}

function SiteHeader({ college, path, home, themeControl }) {
  const [menuPath, setMenuPath] = useState(null);
  const menuOpen = menuPath === path;
  const MenuIcon = menuOpen ? X : Menu;
  return <header className="public-nav">
    <div className="placement-wrap placement-nav-row">
      <Brand college={college}/>
      <nav id="public-navigation" aria-label="Public website" className={menuOpen ? 'expanded' : ''}>
        {navigation.map(([url, label]) => <NavLink end to={url} key={url} onClick={() => setMenuPath(null)}
          aria-current={url === '/' && home ? 'page' : undefined}
          className={url === '/' && home ? 'active' : undefined}>{label}</NavLink>)}
      </nav>
      <div className="placement-nav-actions">
        {themeControl}
        <Link className="btn placement-primary" to="/login">Login</Link>
        <button className="btn placement-outline placement-menu" type="button" aria-label="Toggle public navigation"
          aria-controls="public-navigation" aria-expanded={menuOpen}
          onClick={() => setMenuPath(menuOpen ? null : path)}><MenuIcon size={19} aria-hidden="true"/></button>
      </div>
    </div>
  </header>;
}

function SectionHeading({ label, title, description, Heading = 'h2', action }) {
  return <div className="placement-section-heading">
    <div>
      {label && <p className="placement-kicker">{label}</p>}
      <Heading>{title}</Heading>
      {description && <p>{description}</p>}
    </div>
    {action}
  </div>;
}

function Hero({ college }) {
  return <section className="placement-hero-band">
    <div className="placement-wrap placement-hero">
      <div className="placement-hero-copy">
        <p className="placement-hero-label"><GraduationCap size={18} aria-hidden="true"/> {college}</p>
        <h1>Your <span>placement</span> journey starts here</h1>
        <p className="placement-hero-intro">The Training and Placement Cell connects enrolled students with campus recruitment, from the first application through the placement offer.</p>
        <div className="d-flex flex-wrap gap-2">
          <Link className="btn placement-primary" to="/login">Get Started <ArrowRight size={17} aria-hidden="true"/></Link>
          <Link className="btn placement-outline" to="/process">How It Works</Link>
        </div>
      </div>
      <div className="cpms-campus-photo"><img src={campusPhoto} alt="Illustrative engineering college campus" fetchPriority="high"/></div>
    </div>
  </section>;
}

function DataState({ pending, label, children }) {
  return pending ? <Loading label={'Loading ' + label}/> : children;
}

function Statistics({ overview, pending, Heading }) {
  const available = metrics.filter(([key]) => count(overview?.statistics?.[key]));
  return <section className="placement-wrap placement-section">
    <SectionHeading label="Placement outcomes" title="Placement statistics" Heading={Heading}/>
    <DataState pending={pending} label="placement statistics">
      {available.length ? <dl className="placement-metrics">
        {available.map(([key, Icon, label, suffix = '']) => <div className="placement-card placement-metric" key={key}>
          <span className={'placement-symbol' + (key === 'selectedStudents' || key === 'acceptedStudents' ? ' placement-green' : '')}>
            <Icon size={20} aria-hidden="true"/>
          </span>
          <dt>{label}</dt><dd>{numbers.format(overview.statistics[key])}{suffix}</dd>
        </div>)}
      </dl> : <p className="placement-empty">Placement statistics are currently unavailable.</p>}
    </DataState>
  </section>;
}

function CompanyMark({ name, logo }) {
  const [failedLogo, setFailedLogo] = useState(null);
  const initials = name?.replace(/\s*\(Synthetic\)$/, '').trim().split(/\s+/).slice(0, 2)
    .map(word => word.charAt(0).toUpperCase()).join('');
  return <span className="placement-company-mark" aria-hidden="true">
    {logo && failedLogo !== logo ? <img src={logo} alt="" loading="lazy" onError={() => setFailedLogo(logo)}/>
      : initials || <Building2 size={22}/>}
  </span>;
}

function Companies({ overview, pending, home, Heading }) {
  const companies = overview?.companies ?? [];
  return <section className="placement-wrap placement-section">
    <SectionHeading title="Recruiting companies" Heading={Heading} description="Companies with published placement drives."
      action={home && companies.length > 6 && <Link className="btn placement-outline" to="/companies">View All Companies <ArrowRight size={16} aria-hidden="true"/></Link>}/>
    <DataState pending={pending} label="recruiting companies">
      {companies.length ? <ul className="placement-company-grid">
        {(home ? companies.slice(0, 6) : companies).map(company => <li className="placement-card placement-company" key={company._id}>
          <CompanyMark name={company.name} logo={company.logo}/>
          <strong>{company.name}</strong>
          {company.industry && <small>{company.industry}</small>}
        </li>)}
      </ul> : <p className="placement-empty">{overview ? 'No companies have published drives.' : 'Recruiting companies are currently unavailable.'}</p>}
    </DataState>
  </section>;
}

function Process({ Heading }) {
  return <section className="placement-band"><div className="placement-wrap placement-section">
    <SectionHeading title="The placement process" Heading={Heading}/>
    <ol className="placement-steps">
      {steps.map(([Icon, title, description], index) => <li key={title}>
        <div className="placement-step-marker"><Icon size={23} aria-hidden="true"/><span>{index + 1}</span></div>
        <h3>{title}</h3><p>{description}</p>
      </li>)}
    </ol>
  </div></section>;
}

function Portals() {
  return <section className="placement-wrap placement-section">
    <SectionHeading title="Portal access by role"/>
    <div className="placement-portals">
      {roles.map(([slug, Icon, title, description]) => <article key={slug} className={'placement-card placement-role placement-role-' + slug}>
        <span className="placement-symbol"><Icon size={22} aria-hidden="true"/></span>
        <h3>{title}</h3><p>{description}</p>
        <Link to={'/login/' + slug}>{title} Portal <ArrowRight size={17} aria-hidden="true"/></Link>
      </article>)}
    </div>
  </section>;
}

function Analytics({ statistics }) {
  const { selectedStudents, acceptedStudents } = statistics ?? {};
  if (!count(selectedStudents) || !count(acceptedStudents) || selectedStudents === 0 || acceptedStudents > selectedStudents) return null;
  const values = { 'Accepted an offer': acceptedStudents, 'Other selected students': selectedStudents - acceptedStudents };
  return <section className="placement-wrap placement-section placement-analytics">
    <div className="placement-card placement-analytics-card">
      <div>
        <SectionHeading label="Placement analytics" title="Offer acceptance"
          description="Offer responses among students with a recorded selection."/>
        <dl>{Object.entries(values).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{numbers.format(value)}</dd></div>)}</dl>
      </div>
      <ReportChart values={values} label="Offer acceptance among selected students" type="doughnut"/>
    </div>
  </section>;
}

function Footer({ college, email }) {
  return <footer className="placement-footer">
    <div className="placement-wrap">
      <div className="placement-footer-grid">
        <div><Brand college={college}/><p>The college’s placement portal for enrolled students.</p></div>
        <div><h2>Quick links</h2><Link to="/about">About</Link><Link to="/statistics">Placement Statistics</Link><Link to="/process">Placement Process</Link></div>
        <div><h2>Students</h2><Link to="/login/student">Student Portal</Link></div>
        <div><h2>Placement Cell</h2><Link to="/companies">Recruiting Companies</Link><Link to="/contact">Contact the Placement Cell</Link>
          {email && <a href={'mailto:' + email}>{email}</a>}</div>
      </div>
      <p className="placement-copyright">© {new Date().getFullYear()} {college}</p>
    </div>
  </footer>;
}

export function PublicSite({ path, themeControl, request }) {
  const home = path === '/' || path === '/home';
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    request('public/overview').then(data => { if (current) setOverview(data); })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
  }, [request, attempt]);

  const college = overview?.college?.name ?? 'College Placement Cell';
  const email = overview?.college?.contactEmail;
  const Heading = home ? 'h2' : 'h1';
  const pending = !overview && !error;
  return <div className="placement-public">
    <a className="visually-hidden-focusable skip-link" href="#public-content">Skip to main content</a>
    <SiteHeader college={college} path={path} home={home} themeControl={themeControl}/>
    <main id="public-content" tabIndex={-1}>
      {home && <Hero college={college}/>}
      {(error || overview?.sampleData) && <div className="placement-wrap placement-notice">
        {error && <div role="alert" className="alert alert-danger mb-0">Placement information could not be loaded.
          <button className="btn btn-link" type="button" onClick={() => { setError(false); retry(value => value + 1); }}>Retry</button>
        </div>}
        {overview?.sampleData && <p className="alert alert-warning mb-0">This environment includes demo placement records.</p>}
      </div>}
      {path === '/process' && <Process Heading={Heading}/>}
      {(home || path === '/statistics') && <Statistics overview={overview} pending={pending} Heading={Heading}/>}
      {home && <div className="placement-wrap cpms-home-flow"><Process Heading="h2"/><Portals/></div>}
      {path === '/statistics' && <Analytics statistics={overview?.statistics}/>}
      {(home || path === '/companies') && <Companies overview={overview} pending={pending} home={home} Heading={Heading}/>}
      {(home || path === '/about') && <section className="placement-band"><div className="placement-wrap placement-section placement-about">
        <SectionHeading title="About the placement cell" Heading={Heading}
          description="The Training and Placement Cell coordinates employer visits, verifies eligibility, and supports enrolled students through selection and offers." action={home && <Link className="btn placement-outline" to="/about">About the Placement Cell</Link>}/>
        <div className="placement-faq"><h2>Frequently asked questions</h2>
          <details><summary>When can I apply?</summary><p>Apply during the published application window after the placement office verifies your profile and you meet the drive criteria.</p></details>
          <details><summary>How do I get a student account?</summary><p>The college administrator creates student accounts for enrolled students. Contact the placement cell if you need access.</p></details>
        </div>
      </div></section>}
      {path === '/contact' && <section className="placement-wrap placement-section">
        <SectionHeading title="Contact the placement cell" Heading={Heading}/>
        <DataState pending={pending} label="contact details">{email ? <a href={'mailto:' + email}>{email}</a>
          : <p className="placement-empty">Contact details are currently unavailable.</p>}</DataState>
      </section>}
    </main>
    <Footer college={college} email={email}/>
  </div>;
}
