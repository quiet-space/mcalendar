// DL-08
import { useEffect, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { ApiError, request } from '../api.ts';
import { useSession } from '../SidePanel.tsx';
import type { WithdrawRequest } from '../types.ts';

const FAILED = '탈퇴하지 못했습니다. 데이터는 그대로입니다. 잠시 뒤 다시 시도해 주세요.';

export function WithdrawDialog({ onClose }: { onClose(): void }) {
  const { endSession } = useSession();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<ApiError>();
  const [saving, setSaving] = useState(false);
  const messages = error?.messagesFor('password') ?? [];

  useEffect(() => {
    dialog.current!.showModal();
  }, []);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    setSaving(true);
    try {
      const body: WithdrawRequest = { password };
      await request('POST', '/me/withdraw', body);
      endSession('탈퇴했습니다.'); // 저장 중에 Esc로 닫았어도 계정은 없어졌다
    } catch (caught) {
      setError(caught as ApiError);
      setSaving(false);
      input.current?.select();
    }
  }

  return (
    <dialog ref={dialog} className="dialog withdraw" aria-labelledby="withdraw-title" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="dialog-head"><h2 id="withdraw-title">회원 탈퇴</h2></div>
        <div className="dialog-body">
          <p>계정, 카테고리, 일정, 보낸 공유 요청, 참여한 공유가 모두 즉시 삭제되고 되돌릴 수 없습니다.</p>
          <div className="field">
            <label htmlFor="withdraw-password">현재 비밀번호</label>
            <input
              ref={input}
              id="withdraw-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={messages.length > 0}
              aria-describedby={messages.length ? 'withdraw-password-error' : undefined}
            />
            {messages.length > 0 && <span id="withdraw-password-error" className="error" role="alert">{messages.join(' ')}</span>}
          </div>
          {error && !messages.length && <div className="error" role="alert">{FAILED}</div>}
        </div>
        <div className="dialog-foot">
          <button type="button" className="button-text" onClick={() => dialog.current!.close()}>취소</button>
          <button type="submit" className="button button-primary" disabled={!password || saving}>탈퇴</button>
        </div>
      </form>
    </dialog>
  );
}
