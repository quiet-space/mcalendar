// W-02
import { useState } from 'react';
import type { SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiError, request, SAVE_FAILED } from '../api.ts';
import type { SignUpRequest } from '../types.ts';

const fields = [
  { name: 'email', label: '이메일', type: 'email', autoComplete: 'username', hint: null },
  { name: 'password', label: '비밀번호', type: 'password', autoComplete: 'new-password', hint: '8자 이상, 영문 대문자, 소문자, 특수문자 포함' },
  { name: 'displayName', label: '표시 이름', type: 'text', autoComplete: 'nickname', hint: null },
];

export function SignupPage() {
  const navigate = useNavigate();
  const [error, setError] = useState<ApiError>();
  const [saving, setSaving] = useState(false);
  // 입력란에 붙는 오류(400, 409)가 아니면 저장 실패다
  const saveFailed = error && !fields.some(({ name }) => error.messagesFor(name).length);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form)) as SignUpRequest;
    setError(undefined);
    setSaving(true);
    try {
      await request('POST', '/signup', body);
      navigate('/login', { state: { notice: '가입했습니다. 로그인해 주세요.' } });
    } catch (caught) {
      const failure = caught as ApiError;
      setError(failure);
      setSaving(false);
      const first = fields.find(({ name }) => failure.messagesFor(name).length);
      if (first) (form.elements.namedItem(first.name) as HTMLInputElement).focus();
    }
  }

  return (
    <>
      <header className="topbar topbar-brand">MCalendar</header>
      <main className="auth">
        <h1>회원가입</h1>
        <form onSubmit={handleSubmit} noValidate>
          {fields.map(({ name, label, type, autoComplete, hint }) => {
            const messages = error?.messagesFor(name) ?? [];
            const describedBy = [hint && `${name}-hint`, messages.length && `${name}-error`].filter(Boolean).join(' ');
            return (
              <div className="field" key={name}>
                <label htmlFor={name}>{label}</label>
                <input id={name} name={name} type={type} autoComplete={autoComplete} aria-invalid={messages.length > 0} aria-describedby={describedBy || undefined} />
                {hint && <span id={`${name}-hint`} className="hint">{hint}</span>}
                {messages.length > 0 && (
                  <span id={`${name}-error`} className="error">
                    {messages.map((message) => <span key={message} className="line">{message}</span>)}
                  </span>
                )}
              </div>
            );
          })}
          {saveFailed && <div className="error" role="alert">{SAVE_FAILED}</div>}
          <button type="submit" className="button button-primary" disabled={saving}>가입</button>
        </form>
        <Link to="/login" className="button-text">로그인</Link>
      </main>
    </>
  );
}
