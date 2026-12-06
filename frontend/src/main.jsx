import React from 'react';
import { createRoot } from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap.min.css';

function App() {
  return <main className="container py-5">
    <h1>College Placement Management System</h1>
    <p>Placement Cell</p>
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
