// DL-01 일정 입력, DL-03 삭제 확인
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode, SubmitEvent, SyntheticEvent } from 'react';
import { ApiError, request, SAVE_FAILED } from '../api.ts';
import { quoteWith, repeatLabels, statusLabels } from '../format.ts';
import { LoadStatus } from '../LoadStatus.tsx';
import type { Category, CategoryList, CreateEventRequest, EventResponse, Repeat } from '../types.ts';

const showModal = (dialog: HTMLDialogElement) => {
  dialog.showModal();
  return () => dialog.close(); // 지우기 전에 닫아야 포커스가 연 자리로 돌아간다
};

/** <dialog>에 펼친다. Esc로 닫히면 onClose를 부른다 */
export const modal = (onClose: () => void) => ({
  ref: showModal,
  // StrictMode에서 닫았다가 다시 연 것의 close 이벤트는 무시한다
  onClose: (event: SyntheticEvent<HTMLDialogElement>) => { if (!event.currentTarget.open) onClose(); },
});

/** 서버가 알려준 이유가 있으면 그대로, 네트워크 오류와 500은 저장 실패 문구 */
export const failureText = (error: ApiError) => (error.status >= 400 && error.status < 500 && error.errors[0]?.message) || SAVE_FAILED;

const fields = ['title', 'categoryId', 'startDate', 'startTime', 'endDate', 'endTime', 'repeat', 'repeatUntil'];

type Props = {
  /** null이면 등록이다 */
  event: EventResponse | null;
  /** 저장·삭제했거나 대상이 사라져 뒤의 화면을 새로 고쳐야 한다 */
  onChanged: () => void;
  onClose: () => void;
};

export function EventFormDialog({ event, onChanged, onClose }: Props) {
  const titleId = useId();
  const [categories, setCategories] = useState<Category[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [repeat, setRepeat] = useState<Repeat>(event?.repeat ?? 'none');
  const [error, setError] = useState<ApiError>();
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const endFollows = useRef(!event); // 종료일자를 직접 고르기 전에는 시작일자를 따라간다

  async function loadCategories() {
    setLoadFailed(false);
    try {
      setCategories((await request<CategoryList>('GET', '/categories')).categories);
    } catch {
      setLoadFailed(true);
    }
  }
  useEffect(() => { loadCategories(); }, []);

  async function save(submit: SubmitEvent<HTMLFormElement>) {
    submit.preventDefault();
    const form = submit.currentTarget;
    const data = new FormData(form);
    const value = (name: string) => (data.get(name) ?? '') as string;
    const body: CreateEventRequest = {
      title: value('title'),
      categoryId: Number(value('categoryId')),
      startDate: value('startDate'),
      startTime: value('startTime') || null,
      endDate: value('endDate'),
      endTime: value('endTime') || null,
      repeat,
      repeatUntil: value('repeatUntil') || null, // 반복이 없음이면 입력란이 없다
    };
    setError(undefined);
    setSaving(true);
    try {
      if (event) await request('PUT', `/events/${event.id}`, { ...body, completed: data.has('completed') });
      else await request('POST', '/events', body);
      onChanged();
      if (form.isConnected) onClose(); // 저장 중에 Esc로 닫았으면 이미 없다
    } catch (caught) {
      const failure = caught as ApiError;
      setError(failure);
      setSaving(false);
      if (failure.status === 404) onChanged();
      const first = fields.find((name) => failure.messagesFor(name).length);
      if (first) (form.elements.namedItem(first) as HTMLElement | null)?.focus();
    }
  }

  // 입력란 하나. 오류는 입력란 바로 아래에 나온다
  function field(name: string, label: string, control: (props: object) => ReactNode) {
    const messages = error?.messagesFor(name) ?? [];
    const id = `${titleId}-${name}`;
    return (
      <div className="field">
        <label htmlFor={id}>{label}</label>
        {control({ id, name, 'aria-invalid': messages.length > 0, 'aria-describedby': messages.length ? `${id}-error` : undefined })}
        {messages.length > 0 && <span id={`${id}-error`} className="error">{messages.join(' ')}</span>}
      </div>
    );
  }

  const general = error && !fields.some((name) => error.messagesFor(name).length);
  // 시간이나 날짜를 일부만 채우면 브라우저가 제출을 막고 알려준다. noValidate를 두지 않는다
  return (
    <>
      <dialog className="dialog dialog-full event-form" aria-labelledby={titleId} {...modal(onClose)}>
        <form onSubmit={save}>
          <div className="dialog-head">
            <span id={titleId}>{event ? '일정 수정' : '일정 등록'}</span>
            <button type="button" className="button-text" onClick={onClose}>닫기</button>
          </div>
          <div className="dialog-body">
            {loadFailed ? <LoadStatus failed="카테고리를" onRetry={loadCategories} /> : !categories ? <LoadStatus /> : (
              <>
                {event && (
                  <div className="form-state">
                    <span>상태: {statusLabels[event.status]}</span>
                    <label className="check"><input type="checkbox" name="completed" defaultChecked={event.status === 'completed'} /> 완료</label>
                  </div>
                )}
                {field('title', '제목', (props) => <input {...props} type="text" defaultValue={event?.title} autoComplete="off" />)}
                {field('categoryId', '카테고리', (props) => (
                  <select {...props} defaultValue={event?.category.id ?? categories.find((category) => category.isDefault)?.id}>
                    {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                  </select>
                ))}
                <div className="form-row">
                  {field('startDate', '시작일자', (props) => (
                    <input {...props} type="date" max="9999-12-31" defaultValue={event?.startDate} onChange={(change) => {
                      const end = change.target.form!.elements.namedItem('endDate') as HTMLInputElement;
                      if (endFollows.current || !end.value) end.value = change.target.value;
                    }} />
                  ))}
                  {field('startTime', '시작 시간 (선택)', (props) => <input {...props} type="time" defaultValue={event?.startTime ?? ''} />)}
                </div>
                <div className="form-row">
                  {field('endDate', '종료일자', (props) => <input {...props} type="date" max="9999-12-31" defaultValue={event?.endDate} onChange={() => { endFollows.current = false; }} />)}
                  {field('endTime', '종료 시간 (선택)', (props) => <input {...props} type="time" defaultValue={event?.endTime ?? ''} />)}
                </div>
                <div className="form-row form-repeat">
                  {field('repeat', '반복', (props) => (
                    <select {...props} value={repeat} onChange={(change) => setRepeat(change.target.value as Repeat)}>
                      {Object.entries(repeatLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  ))}
                  {repeat !== 'none' && field('repeatUntil', '반복 종료일 (선택)', (props) => <input {...props} type="date" max="9999-12-31" defaultValue={event?.repeatUntil ?? ''} />)}
                </div>
              </>
            )}
          </div>
          <div>
            {event && event.repeat !== 'none' && <p className="form-note">반복 일정입니다. 저장하면 지난 발생을 포함해 전체가 바뀝니다.</p>}
            {general && <p className="error form-note" role="alert">{failureText(error)}</p>}
            <div className="dialog-foot">
              {event && <button type="button" className="button-text" onClick={() => setConfirming(true)}>삭제</button>}
              <button type="button" className="button-text" onClick={onClose}>취소</button>
              <button type="submit" className="button button-primary" disabled={saving || !categories}>저장</button>
            </div>
          </div>
        </form>
      </dialog>
      {confirming && <DeleteDialog event={event!} onChanged={onChanged} onDeleted={onClose} onClose={() => setConfirming(false)} />}
    </>
  );
}

// DL-03
function DeleteDialog({ event, onChanged, onDeleted, onClose }: { event: EventResponse; onChanged: () => void; onDeleted: () => void; onClose: () => void }) {
  const titleId = useId();
  const [error, setError] = useState<ApiError>();
  const [saving, setSaving] = useState(false);
  const repeating = event.repeat !== 'none';

  async function remove(submit: SubmitEvent<HTMLFormElement>) {
    submit.preventDefault();
    const form = submit.currentTarget;
    setError(undefined);
    setSaving(true);
    try {
      await request('DELETE', `/events/${event.id}`);
      onChanged();
      if (form.isConnected) onDeleted();
    } catch (caught) {
      setError(caught as ApiError);
      setSaving(false);
      if ((caught as ApiError).status === 404) onChanged();
    }
  }

  return (
    <dialog className="dialog" aria-labelledby={titleId} {...modal(onClose)}>
      <form onSubmit={remove}>
        <div className="dialog-head"><span id={titleId}>일정 삭제</span></div>
        <div className="dialog-body">
          {repeating
            ? `${quoteWith(event.title, '은')} ${repeatLabels[event.repeat]} 반복하는 일정입니다. 삭제하면 지난 발생을 포함해 전체가 지워지고 되돌릴 수 없습니다.`
            : `${quoteWith(event.title, '을')} 삭제합니다. 되돌릴 수 없습니다.`}
        </div>
        {error && <p className="error form-note" role="alert">{failureText(error)}</p>}
        <div className="dialog-foot">
          <button type="button" className="button-text" onClick={onClose}>취소</button>
          <button type="submit" className="button button-primary" disabled={saving}>{repeating ? '전체 삭제' : '삭제'}</button>
        </div>
      </form>
    </dialog>
  );
}
