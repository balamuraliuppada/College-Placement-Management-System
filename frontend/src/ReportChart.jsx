import React from 'react';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import { ArcElement, BarElement, CategoryScale, Chart, LineElement, LinearScale, PointElement, Tooltip } from 'chart.js';

Chart.register(ArcElement, BarElement, CategoryScale, LinearScale, LineElement, PointElement, Tooltip);
const charts = { bar: Bar, doughnut: Doughnut, line: Line };
const colors = ['#6366f1', '#0d9488', '#ca8a04', '#db2777', '#0284c7', '#7c3aed'];

export function ReportChart({ values, label, type = 'bar', integer = true }) {
  const entries = Object.entries(values);
  if (!entries.some(([, count]) => count > 0)) return null;
  const Component = charts[type];
  const axes = { y: { beginAtZero: true, ticks: { precision: integer ? 0 : undefined, color: '#8294af' } },
    x: { ticks: { color: '#8294af' } } };
  return <div className="report-chart">
    <Component role="img" aria-label={label} data={{
      labels: entries.map(([name]) => name),
      datasets: [{ label, data: entries.map(([, count]) => count), backgroundColor: type === 'doughnut' ? colors : colors[0],
        borderColor: type === 'doughnut' ? 'transparent' : colors[0], tension: .25 }],
    }} options={{ responsive: true, maintainAspectRatio: false, animation: false, scales: type === 'doughnut' ? undefined : axes }}/>
  </div>;
}
