// W-03의 월·주·일 뷰와 드래그, 360px 월 뷰의 날짜별 일정
import FullCalendar, { type CalendarOptions, type EventDisplayInfo, type EventDropInfo } from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import interactionPlugin from '@fullcalendar/react/interaction';
import koLocale from '@fullcalendar/react/locales/ko';
import timeGridPlugin from '@fullcalendar/react/timegrid';
import '@fullcalendar/react/skeleton.css';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ApiError, request } from '../api.ts';
import { type CalendarViewName, formatDate, formatListDate, formatTime, formatTimeRange, ownerLabel } from '../format.ts';
import { LoadStatus } from '../LoadStatus.tsx';
import type { CalendarResponse, EventResponse, MovePreview, Person, ShareList } from '../types.ts';
import {
  type CalendarEvent, type CalendarItem, type ItemProps, type Picks, calendarRange, itemsOn, moveDelta, toCalendarItems, visibleEvents,
} from './calendar-items.ts';
import { MoveRepeatDialog } from './MoveRepeatDialog.tsx';

const VIEWS = { month: 'dayGridMonth', week: 'timeGridWeek', day: 'timeGridDay' };
const WEEKDAYS = '일월화수목금토';
const narrowQuery = () => window.matchMedia('(max-width: 1023.98px)');

function useNarrow() {
  return useSyncExternalStore(
    (change) => {
      narrowQuery().addEventListener('change', change);
      return () => narrowQuery().removeEventListener('change', change);
    },
    () => narrowQuery().matches,
  );
}

type Move = { event: CalendarEvent; days: number; minutes: number; preview: MovePreview; revert: () => void };

type Props = {
  view: CalendarViewName;
  /** 기준 날짜 "2027-03-10" */
  date: string;
  /** 서버가 준 오늘(CN-6) */
  today: string;
  /** 바뀌면 다시 조회한다 */
  version: number;
  /** 표시 대상에서 체크를 푼 것 */
  hidden: Picks;
  allHidden: boolean;
  onToday: (today: string) => void;
  onDateClick: (date: string) => void;
  onOpen: (event: EventResponse, owners: Person[]) => void;
  onOpenPanel: () => void;
};

export function EventCalendar({ view, date, today, version, hidden, allHidden, onToday, onDateClick, onOpen, onOpenPanel }: Props) {
  const narrow = useNarrow();
  const { from, to } = calendarRange(view, date);
  const key = `${view} ${from} ${to}`;
  const [data, setData] = useState<{ key: string; events: CalendarEvent[]; owners: Person[] }>();
  const [failed, setFailed] = useState(false);
  const sequence = useRef(0);

  async function load() {
    const current = ++sequence.current; // 늦게 온 옛 응답은 버린다
    setFailed(false);
    try {
      const [calendar, { subscriptions }] = await Promise.all([
        request<CalendarResponse>('GET', `/calendar?from=${from}&to=${to}`),
        request<ShareList>('GET', '/shares'),
      ]);
      if (current !== sequence.current) return;
      onToday(calendar.today);
      setData({ key, events: calendar.events, owners: subscriptions.map(({ owner }) => owner) });
    } catch {
      if (current === sequence.current) setFailed(true);
    }
  }
  // 저장이 끝난 뒤에는 그때 보고 있는 기간을 다시 조회한다
  const reload = useRef(load);
  reload.current = load;
  const [moveFailed, setMoveFailed] = useState(false);
  useEffect(() => {
    setMoveFailed(false);
    load();
  }, [key, version]);

  // 다른 기간의 일정은 보이지 않게 한다
  const shown = data?.key === key ? data : undefined;
  // 배열이 새로 만들어지면 FullCalendar가 끌어 놓은 자리를 덮어쓴다. 꼭 memo한다
  const items = useMemo(
    () => (shown ? toCalendarItems(visibleEvents(shown.events, hidden), shown.owners, view, narrow) : []),
    [shown, hidden, view, narrow],
  );
  const open = (eventId: number) => onOpen(shown!.events.find((event) => event.id === eventId)!, shown!.owners);

  // 드래그. 한 번에 하나만 저장한다
  const busy = useRef(false);
  const [move, setMove] = useState<Move>(); // DL-04
  const [saving, setSaving] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // FullCalendar에는 Esc 취소가 없다. 표시해 두었다가 놓을 때 되돌린다
  const escaped = useRef(false);
  const escape = useCallback((e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    escaped.current = true;
    root.current?.classList.add('is-cancelled');
  }, []);
  useEffect(() => () => document.removeEventListener('keydown', escape), []);

  async function moveFail(error: ApiError, revert: () => void) {
    revert();
    setMoveFailed(true);
    if (error.status === 404) await reload.current(); // 다른 기기에서 지웠다
    busy.current = false;
  }

  async function saveMove({ event, days, minutes, revert }: Omit<Move, 'preview'>) {
    setSaving(true);
    try {
      await request('POST', `/events/${event.id}/move`, { days, minutes });
      await reload.current();
      busy.current = false;
    } catch (error) {
      await moveFail(error as ApiError, revert);
    }
    setSaving(false);
    setMove(undefined);
  }

  async function drop(info: EventDropInfo) {
    if (escaped.current || busy.current) return info.revert();
    const { eventId, occurrence } = info.oldEvent.extendedProps as ItemProps;
    const event = shown!.events.find((other) => other.id === eventId)!;
    const moved = { event, ...moveDelta(info.oldEvent.startStr, info.event!.startStr), revert: info.revert };
    busy.current = true;
    // 저장이나 확인(DL-04)이 끝날 때까지 놓은 자리에 흐리게 둔다
    info.event!.setExtendedProp('pending', true);
    if (event.repeat === 'none') return saveMove(moved);
    try {
      const query = `occurrenceDate=${occurrence.startDate}&days=${moved.days}&minutes=${moved.minutes}`;
      setMove({ ...moved, preview: await request<MovePreview>('GET', `/events/${eventId}/move-preview?${query}`) });
    } catch (error) {
      await moveFail(error as ApiError, moved.revert);
    }
  }

  function cancelMove() {
    if (saving) return setMove(undefined); // 이미 보낸 저장은 끝까지 처리한다
    move!.revert();
    busy.current = false;
    setMove(undefined);
  }

  const content = (info: EventDisplayInfo) => {
    const p = info.event.extendedProps as ItemProps & { pending?: boolean };
    const timeGrid = info.view.type !== 'dayGridMonth';
    const block = timeGrid && !info.event.allDay;
    const bar = !block && (timeGrid || p.rank === 0);
    const classes = [
      'event',
      block ? 'event-block' : bar ? 'event-bar' : '',
      p.own ? 'event-own' : 'event-shared',
      p.done ? 'event-done' : '',
      // 이전·다음 달의 날짜에서 시작하는 조각
      !timeGrid && p.occurrence.startDate.slice(0, 7) !== date.slice(0, 7) ? 'event-outside' : '',
      p.pending ? 'event-pending' : '',
    ].filter(Boolean).join(' ');
    const icon = p.own && <span className="event-icon">{p.icon}</span>;
    const owner = !p.own && <span className="event-owner">{p.owner}</span>;
    const title = <span className="event-title">{info.event.title}</span>;
    // 끄는 중의 미리 보기에 놓일 시간이 나오게, 받은 props가 아니라 지금의 일정에서 읽는다
    const start = info.event.allDay ? '' : info.event.startStr.slice(11, 16);
    if (block) {
      return (
        <span className={classes}>
          {/* 여러 날 일정의 둘째 날부터는 0시에 시작해, 스크롤해도 보이게 붙여 둔다 */}
          <span className="event-stick">
            <span className="event-main">{icon}{title}</span>
            {owner}
            <span className="event-time">{formatTimeRange(start, info.event.endStr.slice(11, 16))}</span>
          </span>
        </span>
      );
    }
    if (narrow) {
      // 360px: 내 일정은 아이콘과 제목, 공유받은 일정은 소유자(막대는 제목도)
      return (
        <span className={classes}>
          <span className="event-main">{icon}{owner}{(p.own || bar) && title}</span>
          {!p.own && !bar && <span className="ec-sr">{info.event.title}</span>}
        </span>
      );
    }
    return (
      <span className={classes}>
        <span className="event-main">{icon}{start && <span className="event-time">{formatTime(start)}</span>}{title}</span>
        {owner}
      </span>
    );
  };

  const selecting = narrow && view === 'month';
  const options: CalendarOptions = {
    plugins: [dayGridPlugin, timeGridPlugin, interactionPlugin],
    locale: koLocale,
    // 벽시계 문자열을 그대로 쓴다. 기기 시간대의 영향을 없앤다(NFR-06)
    timeZone: 'UTC',
    now: today,
    headerToolbar: false,
    firstDay: 0,
    height: selecting ? 'auto' : '100%',
    events: items,
    eventOrder: ['rank', 'start', 'title'],
    eventContent: content,
    eventClass: (info) => `ec-event${info.isDraggable ? ' ec-draggable' : ''}${info.isMirror ? ' ec-mirror' : ''}`,
    rowEventClass: (info) => `ec-row-event${info.isStart ? ' ec-start' : ''}${info.isEnd ? ' ec-end' : ''}`,
    columnEventClass: 'ec-column-event',
    eventClick: (info) => open(info.event.extendedProps.eventId),

    // 날짜
    navLinks: !selecting,
    navLinkDayClick: (day) => onDateClick(day.toISOString().slice(0, 10)),
    dateClick: (info) => {
      if (info.view.type === 'dayGridMonth') onDateClick(info.dateStr);
    },
    dayHeaders: view !== 'day',
    dayHeaderAlign: 'start',
    dayHeaderClass: (info) => `ec-head${info.dow === 0 ? ' ec-sunday' : ''}${info.isToday ? ' ec-today' : ''}`,
    dayHeaderContent: (info) =>
      view === 'week' ? `${WEEKDAYS[info.dow]} ${info.date.getUTCDate()}` : WEEKDAYS[info.dow],
    dayCellClass: (info) => {
      const day = info.date.toISOString().slice(0, 10);
      const empty = view === 'day' && !items.some((item) => item.allDay && item.start <= day && day < item.end);
      return ['ec-cell', info.dow === 0 ? 'ec-sunday' : '', info.isToday ? 'ec-today' : '', info.isOther ? 'ec-other' : '',
        selecting && day === date ? 'ec-selected' : '', empty ? 'ec-empty' : ''].filter(Boolean).join(' ');
    },
    views: {
      dayGridMonth: {
        fixedWeekCount: false,
        dayCellTopContent: (info) => {
          const day = info.date.toISOString().slice(0, 10);
          return narrow ? (
            // FullCalendar가 날짜 칸의 내용을 aria-hidden으로 감싼다. 버튼은 읽혀야 한다
            <button ref={(button) => button?.parentElement?.removeAttribute('aria-hidden')} type="button" className="ec-date" aria-label={`${info.date.getUTCMonth() + 1}월 ${info.date.getUTCDate()}일`} aria-pressed={day === date} onClick={() => onDateClick(day)}>
              {info.date.getUTCDate()}
            </button>
          ) : (
            info.date.getUTCDate()
          );
        },
      },
      timeGrid: {
        slotDuration: '00:30',
        snapDuration: '00:30',
        slotHeaderInterval: '01:00',
        slotMinHeight: 24,
        scrollTime: '08:00',
        slotEventOverlap: false,
        allDayText: '종일',
        timedText: '시간대', // 화면에는 없고 스크린 리더가 읽는다
      },
    },
    slotHeaderContent: (info) => (narrow && view === 'week' ? String(info.date.getUTCHours()).padStart(2, '0') : info.text),
    slotHeaderClass: 'ec-slot-head',
    slotLaneClass: (info) => (info.isMinor ? 'ec-slot ec-slot-minor' : 'ec-slot'),
    dayLaneClass: (info) => `ec-lane${info.isToday ? ' ec-today' : ''}`,
    allDayHeaderClass: 'ec-allday-head',
    dayRowClass: 'ec-week',
    dayHeaderDividerClass: 'ec-divider',
    allDayDividerClass: 'ec-divider',
    slotHeaderDividerClass: 'ec-divider-side',
    highlightClass: 'ec-highlight',

    // 드래그
    editable: true,
    eventDurationEditable: false,
    dragRevertDuration: 0,
    // 종일 영역과 시간대 사이로는 옮기지 않는다. 저장 중에는 놓을 수 없다
    eventAllow: (span, event) => !busy.current && span.allDay === event?.allDay,
    eventDragStart: () => {
      escaped.current = false;
      setMoveFailed(false);
      root.current?.classList.add('is-dragging');
      document.addEventListener('keydown', escape);
    },
    eventDragStop: () => {
      root.current?.classList.remove('is-dragging', 'is-cancelled');
      document.removeEventListener('keydown', escape);
    },
    eventDrop: drop,
  };

  return (
    <div className="calendar-slot">
      {allHidden && (
        <div className="calendar-notice" role="status">
          <span>표시 대상을 모두 숨겼습니다. 볼 사용자와 카테고리를 선택하세요.</span>
          <button type="button" className="button" onClick={onOpenPanel}>표시 대상 열기</button>
        </div>
      )}
      {moveFailed && <p className="error calendar-notice" role="alert">일정을 옮기지 못해 원래 위치로 되돌렸습니다. 다시 시도해 주세요.</p>}
      {failed ? <LoadStatus failed="일정을" onRetry={load} /> : !shown ? <LoadStatus /> : (
        <>
          <div ref={root} key={key} className={`ec ec-view-${view}${selecting ? ' ec-auto' : ''}`}>
            <FullCalendar initialView={VIEWS[view]} initialDate={date} {...options} />
          </div>
          {selecting && <DayList date={date} items={itemsOn(items, date)} events={shown.events} owners={shown.owners} onOpen={open} />}
        </>
      )}
      {move && <MoveRepeatDialog {...move} today={today} saving={saving} onConfirm={() => saveMove(move)} onCancel={cancelMove} />}
    </div>
  );
}

// 360px 월 뷰에서 누른 날짜의 일정
function DayList({ date, items, events, owners, onOpen }: { date: string; items: CalendarItem[]; events: CalendarEvent[]; owners: Person[]; onOpen: (eventId: number) => void }) {
  return (
    <section className="day-list" aria-live="polite">
      <h2>{formatDate(date)}</h2>
      <ul>
        {items.map((item) => {
          const { startDate, startTime, endDate, endTime } = item.occurrence;
          const owner = ownerLabel(events.find((event) => event.id === item.eventId)!.owner, owners, 'full');
          return (
            <li key={item.id}>
              <button type="button" className={item.done ? 'day-item event-done' : 'day-item'} onClick={() => onOpen(item.eventId)}>
                <span className={item.own ? 'event-icon' : 'day-item-gap'}>{item.icon}</span>
                <span className="day-item-title"><span className="event-title">{item.title}</span></span>
                {startTime && (
                  <span className="day-item-time">
                    {startDate === endDate ? formatTimeRange(startTime, endTime!) : `${formatListDate(startDate, startTime, date)} ~ ${formatListDate(endDate, endTime, date)}`}
                  </span>
                )}
                {!item.own && <span className="day-item-owner">{owner.name}{owner.email && ` (${owner.email})`}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
