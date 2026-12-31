// DL-06. (임시, WQ7) 끝내기 전에 확인을 받는다
import { useEffect, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { ApiError, request, SAVE_FAILED } from '../api.ts';
import type { SharingItem, SubscriptionItem } from '../types.ts';

export type EndTarget = { kind: 'stop'; share: SharingItem } | { kind: 'unsubscribe'; share: SubscriptionItem };

export function EndShareDialog({ target, onClose, onSaved, onGone }: {
  target: EndTarget; onClose: () => void; onSaved: () => void; onGone: (message: string) => void;
}) {
  const person = target.kind === 'stop' ? target.share.subscriber : target.share.owner;
  const title = target.kind === 'stop' ? '공유 중지' : '구독 해지';
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    dialog.current!.showModal();
  }, []);

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    setFailed(false);
    setSaving(true);
    try {
      await request('POST', `/shares/${target.share.id}/${target.kind}`);
      dialog.current?.close();
      onSaved();
    } catch (caught) {
      const { status, errors } = caught as ApiError;
      if (status === 404 || status === 409) {
        dialog.current?.close();
        onGone(errors[0]?.message ?? SAVE_FAILED);
      } else {
        setFailed(true);
        setSaving(false);
      }
    }
  }

  return (
    <dialog ref={dialog} className="dialog" aria-labelledby="end-share-title" onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="dialog-head"><h2 id="end-share-title">{title}</h2></div>
        <div className="dialog-body">
          <p className="share-text">
            {person.displayName} ({person.email})
            {target.kind === 'stop'
              ? '에게 내 일정이 더 이상 보이지 않습니다. 다시 보여주려면 상대방이 새로 요청해야 합니다.'
              : '의 일정이 더 이상 보이지 않습니다. 다시 보려면 새로 요청해 승인받아야 합니다.'}
          </p>
          {failed && <div className="error" role="alert">{SAVE_FAILED}</div>}
        </div>
        <div className="dialog-foot">
          <button type="button" className="button-text" onClick={() => dialog.current?.close()}>취소</button>
          <button type="submit" className="button button-primary" disabled={saving}>{title}</button>
        </div>
      </form>
    </dialog>
  );
}
