// DL-02 공유받은 일정 보기. 읽기 전용
import { useId } from 'react';
import { formatDate, formatPeriod, ownerLabel, repeatLabels, statusLabels } from '../format.ts';
import type { EventResponse, Person } from '../types.ts';
import { modal } from './EventFormDialog.tsx';

export function SharedEventDialog({ event, owners, onClose }: { event: EventResponse; owners: Person[]; onClose: () => void }) {
  const titleId = useId();
  const { name, email } = ownerLabel(event.owner, owners, 'full');
  const until = event.repeatUntil ? `${Number(event.repeatUntil.slice(0, 4))}년 ${formatDate(event.repeatUntil)}` : '없음';
  const rows = [
    ['소유자', email ? `${name} (${email})` : name],
    ['기간', formatPeriod(event) + (event.repeat === 'none' ? '' : `, ${repeatLabels[event.repeat]}, 반복 종료일 ${until}`)],
    ['카테고리', event.category.name],
    ['상태', statusLabels[event.status]],
  ];
  return (
    <dialog className="dialog" aria-labelledby={titleId} {...modal(onClose)}>
      <form method="dialog">
        <div className="dialog-head">
          <span id={titleId} className="shared-title">{event.title}</span>
          <button type="submit" className="button-text">닫기</button>
        </div>
        <dl className="dialog-body shared-rows">
          {rows.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}
        </dl>
      </form>
    </dialog>
  );
}
