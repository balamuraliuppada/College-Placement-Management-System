import React from 'react';
import { Bar } from 'react-chartjs-2';
import { BarElement, CategoryScale, Chart, LinearScale, Tooltip } from 'chart.js';

Chart.register(BarElement, CategoryScale, LinearScale, Tooltip);

export function ReportChart({ values, label }) {
  const entries = Object.entries(values);
  if (!entries.some(([, count]) => count > 0)) return null;
  return <div className="report-chart">
    <Bar role="img" aria-label={label} data={{
      labels: entries.map(([name]) => name),
      datasets: [{ label, data: entries.map(([, count]) => count), backgroundColor: '#6699f2' }],
    }} options={{ responsive: true, maintainAspectRatio: false,
      scales: { y: { beginAtZero: true, ticks: { precision: 0, color: '#8294af' } }, x: { ticks: { color: '#8294af' } } },
    }}/>
  </div>;
}
