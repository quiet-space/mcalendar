// W-05
import { useEffect, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { ApiError, request, SAVE_FAILED } from '../api.ts';
import { LoadStatus } from '../LoadStatus.tsx';
import { TopBar } from '../SidePanel.tsx';
import type { Person, ReceivedShareRequestList, SendRequestRequest, SentShareRequest, SentShareRequestList, ShareList, ShareRequestStatus } from '../types.ts';
import { EndShareDialog } from './EndShareDialog.tsx';
import type { EndTarget } from './EndShareDialog.tsx';
import { ShareCategoriesDialog } from './ShareCategoriesDialog.tsx';
import type { CategoriesTarget } from './ShareCategoriesDialog.tsx';

type Data = ShareList & { received: ReceivedShareRequestList['shareRequests']; sent: SentShareRequest[] };
type Section = 'received' | 'sharing' | 'sent' | 'subscriptions';
// id가 있으면 그 줄의 저장 실패, 없으면 사라진 줄의 구역에 보여줄 문구
type Failure = { section: Section; id?: number; text: string };

const statusLabels: Record<ShareRequestStatus, string> = { pending: '대기', approved: '승인', rejected: '거절', cancelled: '취소' };
const shortDate = (date: string) => date.slice(5).split('-').map(Number).join('.');
const names = (categories: { name: string }[]) => categories.map((category) => category.name).join(', ');
const who = ({ displayName, email }: Person) => `${displayName} (${email})`; // 3.3: 공유 화면은 항상 이메일을 붙인다

export function SharesPage() {
  const [data, setData] = useState<Data>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const [busy, setBusy] = useState(false);
  const [categoriesTarget, setCategoriesTarget] = useState<CategoriesTarget>();
  const [endTarget, setEndTarget] = useState<EndTarget>();
  const latest = useRef(0); // 늦게 온 이전 조회가 덮지 않게 한다

  async function load() {
    const sequence = ++latest.current;
    setLoadFailed(false);
    try {
      const [received, sent, shares] = await Promise.all([
        request<ReceivedShareRequestList>('GET', '/share-requests/received'),
        request<SentShareRequestList>('GET', '/share-requests/sent'),
        request<ShareList>('GET', '/shares'),
      ]);
      if (sequence === latest.current) setData({ ...shares, received: received.shareRequests, sent: sent.shareRequests });
    } catch {
      if (sequence === latest.current) setLoadFailed(true);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function changed() {
    setFailure(undefined);
    load();
  }

  // 409, 404: 처리하는 사이 상태가 바뀌었다
  function gone(section: Section, text: string) {
    setFailure({ section, text });
    load();
  }

  // 요청 취소와 거절은 확인 없이 처리한다
  async function act(section: Section, id: number, action: 'cancel' | 'reject') {
    setFailure(undefined);
    setBusy(true);
    try {
      await request('POST', `/share-requests/${id}/${action}`);
      await load();
    } catch (caught) {
      const { status, errors } = caught as ApiError;
      if (status === 404 || status === 409) gone(section, errors[0]?.message ?? SAVE_FAILED);
      else setFailure({ section, id, text: SAVE_FAILED });
    }
    setBusy(false);
  }

  const alert = (section: Section, id?: number) =>
    failure?.section === section && failure.id === id && <div className="error" role="alert">{failure.text}</div>;
  const empty = (text: string) => <p className="share-text share-empty">{text}</p>;

  return (
    <>
      <TopBar>
        <h1 className="screen-name">공유</h1>
      </TopBar>
      {loadFailed ? <LoadStatus failed="공유를" onRetry={load} /> : !data ? <LoadStatus /> : (
        <div className="page shares">
          <div className="share-side">
            <h2>내 일정 공유</h2>
            <section>
              <h3>받은 요청</h3>
              {alert('received')}
              {data.received.length === 0 ? empty('받은 요청이 없습니다.') : (
                <ul className="share-list">
                  {data.received.map((item) => (
                    <li key={item.id}>
                      <div>{who(item.requester)}</div>
                      <div>{shortDate(item.requestedDate)}</div>
                      <p className="share-text">{item.reason}</p>
                      {alert('received', item.id)}
                      <div className="share-line share-answer">
                        <button type="button" className="button-text" disabled={busy} onClick={() => act('received', item.id, 'reject')}>거절</button>
                        <button type="button" className="button" disabled={busy} onClick={() => setCategoriesTarget({ request: item })}>승인할 카테고리 고르기</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h3>공유 중</h3>
              {alert('sharing')}
              {data.sharing.length === 0 ? empty('내 일정을 보는 사람이 없습니다.') : (
                <ul className="share-list">
                  {data.sharing.map((item) => (
                    <li key={item.id} className="share-line">
                      <span className="share-text">{who(item.subscriber)}</span>
                      <span>{names(item.categories)}</span>
                      <span className="share-actions">
                        <button type="button" className="button" disabled={busy} onClick={() => setCategoriesTarget({ share: item })}>공개 카테고리 변경</button>
                        <button type="button" className="button" disabled={busy} onClick={() => setEndTarget({ kind: 'stop', share: item })}>공유 중지</button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <div className="share-side">
            <h2>구독</h2>
            {/* 409는 목록이 뒤처진 것일 수 있어 다시 불러온다 */}
            <SendForm onSent={(sent) => setData((current) => current && { ...current, sent: [sent, ...current.sent] })} onConflict={load} />
            <section>
              <h3>보낸 요청</h3>
              {alert('sent')}
              {data.sent.length === 0 ? empty('보낸 요청이 없습니다.') : (
                <ul className="share-list">
                  {data.sent.map((item) => (
                    <li key={item.id}>
                      <div className="share-line">
                        <span className="share-text">{item.recipientEmail}</span>
                        <span>{statusLabels[item.status]}</span>
                        <span>{shortDate(item.requestedDate)}</span>
                        {item.status === 'pending' && (
                          <span className="share-actions">
                            <button type="button" className="button-text" disabled={busy} onClick={() => act('sent', item.id, 'cancel')}>요청 취소</button>
                          </span>
                        )}
                      </div>
                      <p className="share-text">{item.reason}</p>
                      {alert('sent', item.id)}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h3>구독 중</h3>
              {alert('subscriptions')}
              {data.subscriptions.length === 0 ? empty('구독 중인 사람이 없습니다.') : (
                <ul className="share-list">
                  {data.subscriptions.map((item) => (
                    <li key={item.id} className="share-line">
                      <span className="share-text">{who(item.owner)}</span>
                      <span>{names(item.categories)}</span>
                      <span className="share-actions">
                        <button type="button" className="button-text" disabled={busy} onClick={() => setEndTarget({ kind: 'unsubscribe', share: item })}>구독 해지</button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
      {categoriesTarget && (
        <ShareCategoriesDialog
          target={categoriesTarget}
          onClose={() => setCategoriesTarget(undefined)}
          onSaved={changed}
          onGone={(text) => gone('request' in categoriesTarget ? 'received' : 'sharing', text)}
        />
      )}
      {endTarget && (
        <EndShareDialog
          target={endTarget}
          onClose={() => setEndTarget(undefined)}
          onSaved={changed}
          onGone={(text) => gone(endTarget.kind === 'stop' ? 'sharing' : 'subscriptions', text)}
        />
      )}
    </>
  );
}

// SH-10: 상대방의 가입 여부에 따라 달라지는 것이 없어야 한다
function SendForm({ onSent, onConflict }: { onSent: (sent: SentShareRequest) => void; onConflict: () => void }) {
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<ApiError>();
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const emailErrors = error?.messagesFor('recipientEmail') ?? [];
  const reasonErrors = error?.messagesFor('reason') ?? [];
  const length = [...reason].length; // CN-20

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setError(undefined);
    setDone(false);
    setSaving(true);
    try {
      onSent(await request<SentShareRequest>('POST', '/share-requests', { recipientEmail: email, reason } satisfies SendRequestRequest));
      setEmail('');
      setReason('');
      setDone(true);
    } catch (caught) {
      const failure = caught as ApiError;
      setError(failure);
      if (failure.status === 409) onConflict();
      const first = ['recipientEmail', 'reason'].find((name) => failure.messagesFor(name).length);
      if (first) (form.elements.namedItem(first) as HTMLElement).focus();
    }
    setSaving(false);
  }

  const lines = (id: string, messages: string[]) => messages.length > 0 && (
    <span id={id} className="error">{messages.map((message) => <span key={message} className="line">{message}</span>)}</span>
  );

  return (
    <section>
      <h3>요청 보내기</h3>
      <form className="share-form" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="recipientEmail">상대방 이메일</label>
          <input id="recipientEmail" name="recipientEmail" type="email" autoComplete="off" placeholder="이메일 전체를 정확히 입력" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={emailErrors.length > 0} aria-describedby={emailErrors.length ? 'recipientEmail-error' : undefined} />
          {lines('recipientEmail-error', emailErrors)}
        </div>
        <div className="field">
          <label htmlFor="reason">사유 (필수)</label>
          <textarea id="reason" name="reason" rows={2} required value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={reasonErrors.length > 0 || length > 200} aria-describedby={`reason-hint reason-count${reasonErrors.length ? ' reason-error' : ''}`} />
          {lines('reason-error', reasonErrors)}
          <div className="share-hint">
            <span id="reason-hint" className="hint">상대방에게 알림이 가지 않습니다. 직접 알려 주세요.</span>
            <span id="reason-count" className={length > 200 ? 'error' : 'hint'}>{length}/200</span>
          </div>
        </div>
        {error && !emailErrors.length && !reasonErrors.length && <div className="error" role="alert">{SAVE_FAILED}</div>}
        <button type="submit" className="button button-primary" disabled={saving}>요청 보내기</button>
        <p className="share-text" role="status">{done && '요청을 보냈습니다.'}</p>
      </form>
    </section>
  );
}
