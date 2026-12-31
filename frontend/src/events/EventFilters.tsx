// 왼쪽 패널 아래의 '표시 대상'(캘린더)과 '필터'(목록). 와이어프레임 3.4
import { useId } from 'react';
import { ownerLabel, statusLabels } from '../format.ts';
import { LoadStatus } from '../LoadStatus.tsx';
import type { EventStatus } from '../types.ts';
import type { Picks, Source } from './calendar-items.ts';

/** period는 적용 중인 기간이다. 순서가 틀리게 입력하면 이전 값을 남겨 결과를 유지한다 */
export type ListFilters = Picks & { statuses: EventStatus[]; from: string; to: string; period: [string, string] | null };
export const noFilters: ListFilters = { users: [], categories: [], statuses: [], from: '', to: '', period: null };

type Props = {
  sources: Source[] | undefined;
  failed: boolean;
  onRetry: () => void;
} & (
  | { list: false; value: Picks; onChange: (value: Picks) => void }
  | { list: true; value: ListFilters; onChange: (value: ListFilters) => void }
);

export function EventFilters(props: Props) {
  const { sources, failed, onRetry, list, value } = props;
  const errorId = useId();
  const title = list ? '필터' : '표시 대상';
  const change = (patch: Partial<ListFilters>) => (props.onChange as (next: Picks) => void)({ ...value, ...patch });

  // 캘린더는 체크를 풀면 담고, 목록은 체크하면 담는다
  function box<T>(picked: T[], item: T, save: (next: T[]) => void, label: React.ReactNode, color = '') {
    return (
      <label key={String(item)} className={`check ${color}`}>
        <input type="checkbox" checked={picked.includes(item) === list} onChange={() => save(picked.includes(item) ? picked.filter((other) => other !== item) : [...picked, item])} />
        <span>{label}</span>
      </label>
    );
  }

  const owners = (sources ?? []).flatMap((source) => source.owner ?? []);
  const named = (sources ?? []).map((source) => ({
    ...source,
    ...ownerLabel(source.owner, owners, 'full'),
    color: list ? '' : source.owner ? 'check-shared' : 'check-own',
  }));
  const dates = list ? (value as ListFilters) : undefined;
  const wrongPeriod = dates && dates.from && dates.to && dates.from > dates.to;

  function setDate(patch: { from?: string; to?: string }) {
    const { from, to, period } = { ...dates!, ...patch };
    change({ from, to, period: !from || !to ? null : from <= to ? [from, to] : period });
  }

  return (
    <section className="filters" aria-label={title}>
      <h2>{title}</h2>
      <p className="hint">{list ? '고르지 않은 항목은 적용하지 않습니다.' : '체크를 풀면 숨깁니다.'}</p>
      {!sources ? (failed ? <LoadStatus failed={list ? '필터를' : '표시 대상을'} onRetry={onRetry} /> : <LoadStatus />) : (
        <>
          <fieldset>
            <legend>사용자</legend>
            {named.map((source) => box(value.users, source.key, (users) => change({ users }), <>{source.name}{source.email && <span className="line">{source.email}</span>}</>, source.color))}
          </fieldset>
          <fieldset>
            <legend>카테고리</legend>
            {named.map((source) => (
              <fieldset key={source.key}>
                <legend>{source.name}{source.email && ` ${source.email}`}</legend>
                {source.categories.map((category) => box(value.categories, category.id, (categories) => change({ categories }), category.name, source.color))}
              </fieldset>
            ))}
          </fieldset>
        </>
      )}
      {dates && (
        <>
          <fieldset>
            <legend>상태</legend>
            {(Object.keys(statusLabels) as EventStatus[]).map((status) => box(dates.statuses, status, (statuses) => change({ statuses }), statusLabels[status]))}
          </fieldset>
          <fieldset className="field">
            <legend>기간</legend>
            {(['from', 'to'] as const).map((name) => (
              <input key={name} type="date" max="9999-12-31" aria-label={name === 'from' ? '시작일' : '종료일'} aria-invalid={Boolean(wrongPeriod)} aria-describedby={wrongPeriod ? errorId : undefined}
                value={dates[name]} onChange={(event) => setDate({ [name]: event.target.value })} />
            ))}
            {wrongPeriod && <span id={errorId} className="error" role="alert">종료일을 시작일과 같거나 늦은 날짜로 고쳐 주세요.</span>}
          </fieldset>
          <button type="button" className="button-text" onClick={() => (props.onChange as (next: ListFilters) => void)(noFilters)}>필터 지우기</button>
        </>
      )}
    </section>
  );
}
