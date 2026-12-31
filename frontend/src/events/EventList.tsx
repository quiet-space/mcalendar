// W-03 목록
import { useEffect, useRef, useState } from 'react';
import { ApiError, request } from '../api.ts';
import { formatListDate, ownerLabel, repeatLabels, statusLabels } from '../format.ts';
import { LoadStatus } from '../LoadStatus.tsx';
import type { EventList as EventListResponse, EventResponse, Person, ShareList } from '../types.ts';
import { failureText } from './EventFormDialog.tsx';

type Props = {
  /** "sort=..."로 시작하는 조회 조건 */
  query: string;
  /** 조건에 필터가 있다 */
  filtered: boolean;
  onClear: () => void;
  today: string;
  /** 바뀌면 다시 조회한다 */
  version: number;
  onOpen: (event: EventResponse, owners: Person[]) => void;
  onCount: (count: number | undefined) => void;
};

export function EventList({ query, filtered, onClear, today, version, onOpen, onCount }: Props) {
  const [data, setData] = useState<{ events: EventResponse[]; owners: Person[]; filtered: boolean }>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [checking, setChecking] = useState<Record<number, boolean>>({}); // 저장 중인 완료 표시
  const [alert, setAlert] = useState<string>();
  const loading = useRef(false);

  useEffect(() => {
    let stale = false; // 늦게 온 옛 응답은 버린다
    loading.current = true;
    setFailed(false);
    Promise.all([request<EventListResponse>('GET', `/events?${query}`), request<ShareList>('GET', '/shares')]).then(
      ([{ events }, { subscriptions }]) => {
        if (stale) return;
        loading.current = false;
        setData({ events, owners: subscriptions.map(({ owner }) => owner), filtered });
      },
      () => {
        if (stale) return;
        loading.current = false;
        setFailed(true);
      },
    );
    return () => { stale = true; };
  }, [query, version, attempt]);

  useEffect(() => {
    onCount(failed ? undefined : data?.events.length);
    return () => onCount(undefined);
  }, [data, failed]);

  const reload = () => setAttempt((n) => n + 1);

  async function complete(id: number, completed: boolean) {
    if (id in checking) return;
    setAlert(undefined);
    setChecking((current) => ({ ...current, [id]: completed }));
    try {
      const saved = await request<EventResponse>('PATCH', `/events/${id}/completed`, { completed });
      // 조회 중이면 저장 전의 값이 올 수 있어 다시 조회한다. 아니면 줄만 바꿔 필터에서 빠지지 않게 한다
      if (loading.current) reload();
      else setData((current) => current && { ...current, events: current.events.map((event) => (event.id === id ? saved : event)) });
    } catch (error) {
      setAlert(failureText(error as ApiError));
      if ((error as ApiError).status === 404) reload(); // 다른 기기에서 지웠다
    }
    setChecking(({ [id]: _, ...rest }) => rest);
  }

  return (
    <div className="event-list">
      {alert && <p className="error event-list-alert" role="alert">{alert}</p>}
      {failed ? <LoadStatus failed="일정을" onRetry={reload} /> : !data ? <LoadStatus /> : !data.events.length ? (
        !data.filtered ? <p className="status">일정이 없습니다.</p> : (
          <div className="status">
            <p>조건에 맞는 일정이 없습니다.</p>
            <button type="button" className="button" onClick={onClear}>필터 지우기</button>
          </div>
        )
      ) : (
        <table className="event-table">
          <thead>
            <tr>{['완료', '제목', '시작', '종료', '반복', '카테고리', '소유자', '상태'].map((name) => <th key={name} scope="col">{name}</th>)}</tr>
          </thead>
          <tbody>
            {data.events.map((event) => {
              const owner = ownerLabel(event.owner, data.owners, 'full');
              return (
                <tr key={event.id} className={event.status === 'completed' ? 'is-done' : undefined}>
                  <td className="cell-check">
                    {!event.owner && (
                      <label>
                        <input type="checkbox" aria-label={`${event.title} 완료`} checked={checking[event.id] ?? event.status === 'completed'} onChange={(change) => complete(event.id, change.target.checked)} />
                      </label>
                    )}
                  </td>
                  <td className="cell-title">
                    <button type="button" className="event-link" onClick={() => onOpen(event, data.owners)}><span>{event.title}</span></button>
                  </td>
                  <td className="cell-start">{formatListDate(event.startDate, event.startTime, today)}</td>
                  <td className="cell-end">
                    <span className="narrow-text">~ {!event.lastEndDate && '종료 '}</span>
                    {event.lastEndDate ? formatListDate(event.lastEndDate, event.lastEndTime, today) : '없음'}
                  </td>
                  <td className="cell-repeat">{event.repeat !== 'none' && <><span className="narrow-text">, </span>{repeatLabels[event.repeat]}</>}</td>
                  <td className="cell-category"><span className="narrow-text">/ </span>{event.category.name}</td>
                  <td className="cell-owner">
                    {owner.name}
                    {owner.email && <> <span className="narrow-text">(</span>{owner.email}<span className="narrow-text">)</span></>}
                  </td>
                  <td className={event.status === 'overdue' ? 'cell-status is-overdue' : 'cell-status'}>{statusLabels[event.status]}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
