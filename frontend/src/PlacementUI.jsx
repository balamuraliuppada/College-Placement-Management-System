import React, { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bell, BriefcaseBusiness, Building2, CalendarDays, ChartColumn, FileText, GraduationCap,
  LayoutDashboard, LockKeyhole, Mail, PanelLeft, ShieldCheck, SlidersHorizontal, UserRound, Users } from 'lucide-react';

export const portals = {
  admin: { role: 'ADMIN', name: 'Administrator', navigation: 'Administration', icon: 'shield', description: 'Manage college settings, users, departments and audit history.' },
  officer: { role: 'PLACEMENT_OFFICER', name: 'Placement Officer', navigation: 'Placement office', icon: 'briefcase', description: 'Coordinate placement drives, verify students and publish outcomes.' },
  student: { role: 'STUDENT', name: 'Student', navigation: 'Student portal', icon: 'cap', description: 'Find opportunities, track applications and manage your career profile.' },
  recruiter: { role: 'RECRUITER', name: 'Recruiter', navigation: 'Recruiter portal', icon: 'building', description: 'Manage company drives, review applicants and schedule interviews.' },
};

const icons = {
  cap: GraduationCap, shield: ShieldCheck, briefcase: BriefcaseBusiness, building: Building2,
  grid: LayoutDashboard, mail: Mail, lock: LockKeyhole, arrow: ArrowRight, menu: PanelLeft,
  people: Users, calendar: CalendarDays, bell: Bell, file: FileText, chart: ChartColumn,
  user: UserRound, settings: SlidersHorizontal,
};

export function Icon({ name, size = 20 }) {
  const Component = icons[name];
  return <Component size={size} strokeWidth={1.65} aria-hidden="true"/>;
}

export function Brand({ name = 'College Placement Cell' }) {
  return <Link to="/" className="placement-brand"><span className="brand-icon"><Icon name="cap"/></span><span>{name}</span></Link>;
}

export function Loading({ label = 'Loading…' }) {
  return <div className="placement-loading" role="status"><span className="visually-hidden">{label}</span>
    <span/><span/><span/></div>;
}

export function PlacementVisual({ icon = 'cap' }) {
  return <div className="placement-visual" aria-hidden="true">
    <div className="visual-orbit"/><div className="visual-orbit visual-orbit-inner"/>
    <span className="visual-tile visual-main"><Icon name={icon} size={66}/></span>
    <span className="visual-tile visual-first"><Icon name="briefcase" size={26}/></span>
    <span className="visual-tile visual-second"><Icon name="chart" size={26}/></span>
    <span className="visual-tile visual-third"><Icon name="calendar" size={24}/></span>
  </div>;
}

export function Feedback({ children, error = false }) {
  if (!children) return null;
  return <div className={error ? 'alert alert-danger' : 'alert alert-success placement-feedback'}
    role={error ? 'alert' : 'status'}>{children}</div>;
}

export function ConfirmDialog({ title, children, label, onConfirm, onCancel }) {
  const dialog = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="panel placement-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onCancel(); }}>
    <h2 id={titleId}>{title}</h2>
    <p>{children}</p>
    <div className="d-flex justify-content-end gap-2">
      <button className="btn btn-outline-secondary" onClick={onCancel} autoFocus>Cancel</button>
      <button className="btn btn-primary" onClick={onConfirm}>{label}</button>
    </div>
  </dialog>;
}
