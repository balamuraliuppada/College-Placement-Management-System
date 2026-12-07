import React from 'react';
import { Link } from 'react-router-dom';
import { Icon } from './PlacementUI.jsx';

export function DashboardMetrics({ items, className = '' }) {
  return <div className={'metrics cpms-kpis ' + className}>{items.map(([title, value, icon]) =>
    <div className="panel metric cpms-kpi" key={title}>
      <span className="cpms-kpi-icon"><Icon name={icon}/></span>
      <div><span>{title}</span><strong>{typeof value === 'number' ? value.toLocaleString('en-IN') : value}</strong></div>
    </div>)}</div>;
}

export function DashboardPanel({ title, to, children, className = '' }) {
  return <section className={'panel cpms-dashboard-panel ' + className}>
    <div className="cpms-panel-heading"><h2>{title}</h2>
      {to && <Link to={to} aria-label={'View all ' + title.toLowerCase()}>View all <Icon name="arrow" size={14}/></Link>}
    </div>
    {children}
  </section>;
}
