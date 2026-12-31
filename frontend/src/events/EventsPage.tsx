// W-03. 도구 줄, 뷰 전환, 기준 날짜
import { useEffect, useState } from 'react';
import { request } from '../api.ts';
import { movePeriod, periodLabel, type CalendarViewName } from '../format.ts';
import { PanelBottom, TopBar, useSession } from '../SidePanel.tsx';
import type { CategoryList, EventResponse, EventSort, Person, ShareList } from '../types.ts';
import { hiddenLabel, type Picks, prunePicks, type Source, toSources } from './calendar-items.ts';
import { EventCalendar } from './EventCalendar.tsx';
import { EventFilters, type ListFilters, noFilters } from './EventFilters.tsx';
import { EventFormDialog } from './EventFormDialog.tsx';
import { EventList } from './EventList.tsx';
import { SharedEventDialog } from './SharedEventDialog.tsx';

const views = [['day', '일간'], ['week', '주간'], ['month', '월간'], ['list', '목록']] as const;
const sorts: [EventSort, string][] = [['startAsc', '시작일시 오름차순'], ['startDesc', '시작일시 내림차순'], ['endAsc', '종료일시 오름차순'], ['endDesc', '종료일시 내림차순']];

export function EventsPage() {
  const { me, openPanel } = useSession();
  const [view, setView] = useState<CalendarViewName | 'list'>('month'); // SQ4
  const [date, setDate] = useState(me.today); // 기준 날짜
  const [sort, setSort] = useState<EventSort>('startAsc'); // SQ4
  const [count, setCount] = useState<number>();
  const [version, setVersion] = useState(0); // 저장하거나 삭제하면 올려 뒤의 화면을 다시 조회한다
  // event가 null이면 새 일정이다. owners는 소유자 이름이 겹치는지 볼 때 쓴다
  const [opened, setOpened] = useState<{ event: EventResponse | null; owners: Person[] }>();

  const [today, setToday] = useState(me.today); // 캘린더를 조회할 때마다 서버의 값으로 바꾼다
  // 캘린더의 표시 대상과 목록의 필터는 따로 둔다. 화면을 떠나면 처음 상태다 (SQ3)
  const [hidden, setHidden] = useState<Picks>({ users: [], categories: [] });
  const [filters, setFilters] = useState<ListFilters>(noFilters);
  const [sources, setSources] = useState<Source[]>();
  const [sourcesFailed, setSourcesFailed] = useState(false);
  const [sourcesAttempt, setSourcesAttempt] = useState(0);

  // 뷰나 기간을 바꾸면 사용자와 카테고리도 다시 조회한다
  useEffect(() => {
    let stale = false;
    setSourcesFailed(false);
    Promise.all([request<CategoryList>('GET', '/categories'), request<ShareList>('GET', '/shares')]).then(
      ([{ categories }, { subscriptions }]) => {
        if (stale) return;
        const next = toSources(categories, subscriptions);
        setSources(next);
        setHidden((current) => prunePicks(current, next));
        setFilters((current) => prunePicks(current, next));
      },
      () => { if (!stale) setSourcesFailed(true); },
    );
    return () => { stale = true; };
  }, [view, date, version, sourcesAttempt]);

  const { users, categories, statuses, period } = filters;
  const filterCount = users.length + categories.length + statuses.length + (period ? 1 : 0);
  const query = [
    `sort=${sort}`,
    users.length && `userIds=${users}`,
    categories.length && `categoryIds=${categories}`,
    statuses.length && `statuses=${statuses}`,
    period && `from=${period[0]}&to=${period[1]}`,
  ].filter(Boolean).join('&');
  const label = hiddenLabel(hidden, sources);
  const sourceProps = { sources, failed: sourcesFailed, onRetry: () => setSourcesAttempt((n) => n + 1) };
  const open = (event: EventResponse | null, owners: Person[] = []) => setOpened({ event, owners });
  const close = () => setOpened(undefined);

  return (
    <>
      <TopBar>
        <button type="button" className="button-text" onClick={openPanel}>{view !== 'list' ? label : filterCount ? `필터 ${filterCount}개` : '필터 없음'}</button>
        <button type="button" className="button button-primary" onClick={() => open(null)}>일정 등록</button>
      </TopBar>

      <div className="toolbar">
        <div className="toolbar-period">
          {view === 'list' ? (
            <span role="status">{count !== undefined && `일정 ${count}건`}</span>
          ) : (
            <>
              <strong className="period" aria-live="polite">{periodLabel(view, date)}</strong>
              <div className="button-group">
                <button type="button" className="button" aria-label="이전 기간" onClick={() => setDate(movePeriod(view, date, -1, today))}><Arrow d="M10 3 5 8l5 5" /></button>
                <button type="button" className="button" aria-label="다음 기간" onClick={() => setDate(movePeriod(view, date, 1, today))}><Arrow d="m6 3 5 5-5 5" /></button>
                <button type="button" className="button" onClick={() => setDate(today)}>오늘</button>
              </div>
            </>
          )}
        </div>
        <div className="button-group view-switch" role="group" aria-label="보기">
          {views.map(([name, label]) => (
            <button key={name} type="button" className="button" aria-pressed={view === name} onClick={() => setView(name)}>{label}</button>
          ))}
        </div>
        {view === 'list' && (
          <label className="toolbar-sort field">
            정렬
            <select value={sort} onChange={(event) => setSort(event.target.value as EventSort)}>
              {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        )}
      </div>

      {view === 'list' ? (
        <EventList query={query} filtered={filterCount > 0} onClear={() => setFilters(noFilters)} today={today} version={version} onOpen={open} onCount={setCount} />
      ) : (
        <EventCalendar
          view={view} date={date} today={today} version={version} hidden={hidden} allHidden={label === '모두 숨김'}
          onToday={setToday} onOpen={open} onOpenPanel={openPanel}
          onDateClick={(day) => {
            setDate(day);
            // 360px의 월 뷰에서는 격자 아래에 그날의 일정을 보여준다
            if (!(view === 'month' && matchMedia('(max-width: 1023.98px)').matches)) setView('day');
          }}
        />
      )}

      <PanelBottom>
        {view === 'list'
          ? <EventFilters list value={filters} onChange={setFilters} {...sourceProps} />
          : <EventFilters list={false} value={hidden} onChange={setHidden} {...sourceProps} />}
      </PanelBottom>

      {opened && (opened.event?.owner ? (
        <SharedEventDialog event={opened.event} owners={opened.owners} onClose={close} />
      ) : (
        <EventFormDialog event={opened.event} onChanged={() => setVersion((n) => n + 1)} onClose={close} />
      ))}
    </>
  );
}

function Arrow({ d }: { d: string }) {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d={d} /></svg>;
}
