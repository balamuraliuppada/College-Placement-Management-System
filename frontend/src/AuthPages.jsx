import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Brand, Icon, portals } from './PlacementUI.jsx';

export function PortalSelection({ themeControl, currentPortal }) {
  return <div className="entry-page">
    <header className="entry-header"><Brand name="CPMS"/>{themeControl}</header>
    <main className="portal-selection">
      <h1>Choose your portal</h1>
      <p className="text-secondary">Select the workspace that matches your college placement account.</p>
      {currentPortal && <Link className="btn btn-outline-primary mb-3" to={currentPortal}>Return to your dashboard</Link>}
      <div className="role-grid">{Object.entries(portals).map(([slug, role]) =>
        <Link className="role-card" to={'/login/' + slug} key={slug}>
          <span className="role-icon"><Icon name={role.icon} size={25}/></span>
          <h2>{role.name}</h2><p>{role.description}</p>
          <span className="role-continue">Continue <Icon name="arrow" size={16}/></span>
        </Link>)}</div>
      <Link to="/" className="entry-back">Back to homepage</Link>
    </main>
  </div>;
}

export function AuthLayout({ title, role, themeControl, children }) {
  return <div className="entry-page">
    <header className="entry-header"><Brand name="CPMS"/>{themeControl}</header>
    <main className="auth-grid">
      <section className="auth-art">
        <div><span className="auth-role-icon"><Icon name={role?.icon ?? 'cap'} size={32}/></span><h2>{role?.navigation ?? 'College Placement Cell'}</h2>
          <p>{role?.description ?? 'Your college placement workspace.'}</p></div>
      </section>
      <section className="auth-content">
        <Link to="/login" className="entry-back">Back to portal selection</Link>
        <h1>{title}</h1>
        {children}
        <Link to="/" className="entry-back">Back to homepage</Link>
      </section>
    </main>
  </div>;
}

export function LoginForm({ onLogin, slug }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const body = Object.fromEntries(new FormData(event.currentTarget));
    if (slug === 'student' && !body.email.includes('@')) {
      body.email = body.email.trim().toUpperCase();
    }
    setBusy(true);
    setError('');
    try { await onLogin(body); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit}>
    <fieldset disabled={busy}>
      <div className="auth-field"><label htmlFor="login-email">{slug === 'student' ? 'Email or roll number' : 'Email'}</label>
        <div className="auth-input"><Icon name="mail"/><input className="form-control" id="login-email" name="email"
          type={slug === 'student' ? 'text' : 'email'} autoComplete="username" required/></div>
      </div>
      <div className="auth-field"><label htmlFor="login-password">Password</label>
        <div className="auth-input auth-password"><Icon name="lock"/><input className="form-control" id="login-password"
          name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required/>
          <button type="button" className="btn btn-sm" onClick={() => setVisible(value => !value)}
            aria-controls="login-password">{visible ? 'Hide' : 'Show'}</button></div>
      </div>
      <Link to="/forgot-password" state={{ slug }}>Forgot password?</Link>
      {error && <p role="alert" className="alert alert-danger mt-3 mb-0">{error}</p>}
      <button className="btn btn-primary w-100 mt-3" type="submit">
        {busy && <span className="spinner-border spinner-border-sm me-2" aria-hidden="true"/>}{busy ? 'Signing in…' : 'Sign in'}
      </button>
    </fieldset>
  </form>;
}
