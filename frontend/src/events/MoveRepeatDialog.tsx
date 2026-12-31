// DL-04 반복 일정 드래그 확인. 값은 미리보기 API의 응답을 쓴다
import { useId } from 'react';
import { formatDate, formatTime, repeatLabels } from '../format.ts';
import type { EventResponse, MovePreview, StartChange } from '../types.ts';
import { modal } from './EventFormDialog.tsx';

type Props = {
  event: EventResponse;
  preview: MovePreview;
  days: number;
  minutes: number;
  today: string;
  saving: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** "2일 뒤로". 날짜가 그대로면 "1시간 30분 앞으로" */
function amount(days: number, minutes: number): string {
  const [value, size] = days ? [days, `${Math.abs(days)}일`]
    : [minutes, [[Math.floor(Math.abs(minutes) / 60), '시간'], [Math.abs(minutes) % 60, '분']].flatMap(([n, unit]) => (n ? `${n}${unit}` : [])).join(' ')];
  return `${size} ${value > 0 ? '뒤로' : '앞으로'}`;
}

export function MoveRepeatDialog({ event, preview, days, minutes, today, saving, onConfirm, onCancel }: Props) {
  const titleId = useId();
  const date = (value: string) => (value.slice(0, 4) === today.slice(0, 4) ? '' : `${Number(value.slice(0, 4))}년 `) + formatDate(value);
  const change = ({ from, to }: StartChange) =>
    [from, to].map((at) => date(at.date) + (minutes && at.time ? ` ${formatTime(at.time)}` : '')).join(' → ');
  const { occurrence, first, repeatUntil, actualDate, movedDates } = preview;
  const parts = (value: string) => value.split('-').map(Number).slice(1);
  const [toMonth, toDay] = parts(occurrence.to.date);
  const [month, day] = actualDate ? parts(actualDate) : [0, 0];
  return (
    <dialog className="dialog move-dialog" aria-labelledby={titleId} {...modal(onCancel)} onCancel={(e) => saving && e.preventDefault()}>
      <form onSubmit={(submit) => { submit.preventDefault(); onConfirm(); }}>
        <div className="dialog-head"><span id={titleId}>반복 일정 전체 옮기기</span></div>
        <div className="dialog-body">
          <p>'{event.title}'의 모든 발생이 {amount(days, minutes)} 옮겨집니다. 지난 발생도 함께 옮겨집니다.</p>
          <dl>
            <div><dt>놓은 발생</dt><dd>{change(occurrence)}</dd></div>
            <div><dt>첫 발생</dt><dd>{change(first)}</dd></div>
            {repeatUntil && <div><dt>반복 종료일</dt><dd>{date(repeatUntil.from)} → {date(repeatUntil.to)}</dd></div>}
          </dl>
          {movedDates.length > 0 && (
            <p>옮긴 뒤의 날짜 ({repeatLabels[event.repeat]})<span className="move-dates">{movedDates.map(date).join(', ')}</span></p>
          )}
          {actualDate === null ? <p className="error">! 옮기면 이 발생은 반복 종료일을 넘어 사라집니다.</p>
            : actualDate !== occurrence.to.date && (
              <p className="error">
                {month === toMonth ? `! ${month}월에는 놓은 ${toDay}일이 아니라 ${day}일에 나타납니다.` : `! 놓은 ${toMonth}월 ${toDay}일이 아니라 ${month}월 ${day}일에 나타납니다.`}
              </p>
            )}
        </div>
        <div className="dialog-foot">
          <button type="button" className="button-text" onClick={onCancel} disabled={saving}>취소</button>
          <button type="submit" className="button button-primary" disabled={saving}>전체 옮기기</button>
        </div>
      </form>
    </dialog>
  );
}
