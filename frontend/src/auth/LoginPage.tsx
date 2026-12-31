// W-01
import { useEffect, useState } from 'react';
import type { SubmitEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ApiError, login, SAVE_FAILED } from '../api.ts';

export function LoginPage({ onLogin }: { onLogin(): void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [notice] = useState<string | undefined>(() => location.state?.notice);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // 안내는 한 번만 보여준다
  useEffect(() => {
    if (location.state) navigate('/login', { replace: true });
  }, []);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const password = form.elements.namedItem('password') as HTMLInputElement;
    const values = new FormData(form);
    setErrors([]);
    setSaving(true);
    try {
      await login(String(values.get('email')), password.value);
      onLogin();
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) {
        setErrors(error.messagesFor(null));
        password.value = '';
        password.focus();
      } else {
        setErrors([SAVE_FAILED]);
      }
      setSaving(false);
    }
  }

  return (
    <>
      <header className="topbar topbar-brand">MCalendar</header>
      <main className="auth">
        <h1>로그인</h1>
        {notice && <p role="status">{notice}</p>}
        <form onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="email">이메일</label>
            <input id="email" name="email" type="email" autoComplete="username" />
          </div>
          <div className="field">
            <label htmlFor="password">비밀번호</label>
            <input id="password" name="password" type="password" autoComplete="current-password" />
          </div>
          {errors.length > 0 && <div className="error" role="alert">{errors.join(' ')}</div>}
          <button type="submit" className="button button-primary" disabled={saving}>로그인</button>
        </form>
        <Link to="/signup" className="button-text">회원가입</Link>
      </main>
    </>
  );
}
