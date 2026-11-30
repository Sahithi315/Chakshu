import React, { useEffect, useRef, useState } from 'react';
import { LockKeyhole, Stethoscope } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

export default function StaffLogin() {
  const [params] = useSearchParams();
  const role = params.get('role') === 'nurse' ? 'nurse' : 'doctor';
  const defaultUsername = `${role}.demo`;
  const formRef = useRef(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isLocal) return;
    const form = formRef.current;
    const controller = new AbortController();
    async function autofill() {
      const response = await fetch(`/api/auth/staff/local-demo/${role}`, { signal: controller.signal });
      if (!response.ok) return;
      const { password } = await response.json();
      if (!controller.signal.aborted && form.elements.username.value === defaultUsername && !form.elements.password.value) {
        form.elements.password.value = password;
      }
    }
    autofill().catch(() => {});
    return () => controller.abort();
  }, [role, defaultUsername]);

  const submit = async (event) => {
    event.preventDefault();
    const credentials = new FormData(event.currentTarget);
    setError('');
    setSubmitting(true);
    try {
      const password = credentials.get('password');
      const user = await login(credentials.get('username'), password);
      navigate(user.role === 'doctor' ? '/doctor/queue' : '/nurse/queue', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-shell">
      <form key={defaultUsername} ref={formRef} className="card login-card" method="post" onSubmit={submit}>
        <div className="login-icon"><LockKeyhole size={26} /></div>
        <h2>{role === 'nurse' ? 'Nurse sign-in' : 'Doctor sign-in'}</h2>
        {error && <div className="auth-error">{error}</div>}
        <label className="form-label" htmlFor="staff-username">Username</label>
        <input id="staff-username" name="username" className="form-input" defaultValue={defaultUsername} autoComplete="username" required />
        <label className="form-label" htmlFor="staff-password" style={{ marginTop: 16 }}>Password</label>
        <input id="staff-password" name="password" type="password" className="form-input" autoComplete="current-password" required />
        <button type="submit" className="btn-primary login-submit" disabled={submitting}>
          <Stethoscope size={17} />{submitting ? 'Signing in...' : 'Sign in securely'}
        </button>
      </form>
    </div>
  );
}
