import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Brand, Icon } from './PlacementUI.jsx';

const sectionIcons = {
  dashboard: 'grid', officers: 'user', users: 'people', departments: 'building', 'academic-batches': 'cap',
  settings: 'settings', 'audit-logs': 'file', profile: 'user', companies: 'building',
  drives: 'briefcase', students: 'people', announcements: 'mail', applications: 'file',
  interviews: 'calendar', calendar: 'calendar', results: 'shield', reports: 'chart', opportunities: 'briefcase',
  offers: 'shield', notifications: 'bell',
};

export const sectionPath = (slug, section) => '/' + slug + (section === 'dashboard' ? '' : '/' + section);

export function DashboardLayout({ slug, portal, pages, section, user, signOut, themeControl, token, request, children }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const [unread, setUnread] = useState(0);
  const searchTarget = {
    admin: ['/admin/students', 'Search student accounts'],
    officer: ['/officer/drives', 'Search placement drives'],
    student: ['/student/opportunities', 'Search portal opportunities'],
  }[slug];
  const [collapsed, setCollapsed] = useState(false);
  const [openPath, setOpenPath] = useState(null);
  const drawerOpen = openPath === pathname;
  const mobileToggle = useRef(null);
  const sidebar = useRef(null);
  function closeDrawer() {
    setOpenPath(null);
    mobileToggle.current?.focus();
  }
  useEffect(() => {
    if (!drawerOpen) return;
    sidebar.current?.querySelector('nav a')?.focus();
    const close = event => { if (event.key === 'Escape') closeDrawer(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [drawerOpen]);
  useEffect(() => {
    if (slug !== 'student') return;
    let live = true;
    const load = () => request('notifications/unread', token).then(result => { if (live) setUnread(result.unread); }).catch(() => {});
    load();
    const interval = window.setInterval(load, 45000);
    return () => { live = false; window.clearInterval(interval); };
  }, [slug, pathname, token, request]);

  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  return <div className={'portal dashboard-shell' + (collapsed ? ' sidebar-collapsed' : '') + (drawerOpen ? ' drawer-open' : '')}>
    <a className="visually-hidden-focusable skip-link" href="#dashboard-content">Skip to main content</a>
    {drawerOpen && <button className="drawer-backdrop" aria-label="Close navigation" onClick={closeDrawer}/>}
    <aside ref={sidebar} id="portal-navigation" className="dashboard-sidebar">
      <Brand name="CPMS"/>
      <p className="sidebar-role">{portal.navigation}</p>
      <nav aria-label={portal.navigation}>
        {Object.entries(pages).filter(([key]) => !['users', 'notifications'].includes(key) && !(slug === 'admin' && key === 'profile')).map(([key, title]) => <NavLink end key={key} to={sectionPath(slug, key)}
          onClick={() => setOpenPath(null)} aria-label={title} title={title}
          className={key === section ? 'selected' : undefined}>
          <Icon name={sectionIcons[key] || 'file'}/><span>{title}</span>
        </NavLink>)}
      </nav>
      <button type="button" title="Sign out" className="cpms-sidebar-logout" onClick={signOut}><Icon name="lock"/><span>Logout</span></button>
    </aside>
    <div className="workspace">
      <header className="dashboard-topbar">
        <div className="dashboard-heading-controls">
          <button type="button" className="btn btn-outline-secondary desktop-menu" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-controls="portal-navigation" aria-expanded={!collapsed} onClick={() => setCollapsed(value => !value)}><Icon name="menu"/></button>
          <button type="button" ref={mobileToggle} className="btn btn-outline-secondary mobile-menu" aria-label={drawerOpen ? 'Close navigation' : 'Open navigation'}
            aria-controls="portal-navigation" aria-expanded={drawerOpen} onClick={() => setOpenPath(drawerOpen ? null : pathname)}><Icon name="menu"/></button>
          <nav className="dashboard-crumbs" aria-label="Breadcrumb">
            {section === 'dashboard' ? <span aria-current="page">{portal.navigation}</span> : <>
              <Link to={sectionPath(slug, 'dashboard')}>{portal.navigation}</Link>
              <span aria-hidden="true"> / </span><span aria-current="page">{pages[section]}</span></>}
          </nav>
        </div>
        <form className="cpms-workspace-search" role="search" key={pathname + search} onSubmit={event => {
          event.preventDefault();
          const term = String(new FormData(event.currentTarget).get('search')).trim();
          const query = term ? '?' + new URLSearchParams({ search: term }) : '';
          navigate(searchTarget[0] + query);
        }}>
          <input className="form-control form-control-sm" type="search" name="search" maxLength={120} aria-label={searchTarget[1]}
            placeholder={searchTarget[1]} defaultValue={new URLSearchParams(search).get('search') ?? ''}/>
          <button className="btn btn-outline-primary btn-sm" type="submit">Go</button>
        </form>
        <div className="dashboard-account">
          {pages.notifications && <Link className="btn btn-outline-secondary" to={sectionPath(slug, 'notifications')} aria-label={unread ? `Notifications (${unread} unread)` : 'Notifications'}><Icon name="bell"/>{unread > 0 && <span className="cpms-notice-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}</Link>}
          {themeControl}
          <details className="profile-menu">
            <summary aria-label="Account menu"><span className="profile-avatar" aria-hidden="true">{initials}</span><span className="profile-name">{user.name}<small>{portal.name}</small></span></summary>
            <div className="profile-options">
              <strong>{user.name}</strong><span className="text-secondary small">{user.email}</span>
              {pages.profile && <Link to={sectionPath(slug, 'profile')} onClick={event => event.currentTarget.closest('details').open = false}>My profile</Link>}
              {pages.settings && slug === 'student' && <Link to={sectionPath(slug, 'settings')} onClick={event => event.currentTarget.closest('details').open = false}>Account settings</Link>}
              <button className="btn btn-outline-secondary btn-sm" onClick={signOut}>Sign out</button>
            </div>
          </details>
        </div>
      </header>
      <main id="dashboard-content">{children}</main>
    </div>
  </div>;
}
