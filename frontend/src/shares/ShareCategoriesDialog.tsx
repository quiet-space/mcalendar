// DL-05
import { useEffect, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { ApiError, request, SAVE_FAILED } from '../api.ts';
import { LoadStatus } from '../LoadStatus.tsx';
import type { Category, CategoryList, ReceivedShareRequest, SharingItem } from '../types.ts';

/** request는 승인, share는 변경 */
export type CategoriesTarget = { request: ReceivedShareRequest } | { share: SharingItem };

export function ShareCategoriesDialog({ target, onClose, onSaved, onGone }: {
  target: CategoriesTarget; onClose: () => void; onSaved: () => void; onGone: (message: string) => void;
}) {
  const approving = 'request' in target;
  const person = approving ? target.request.requester : target.share.subscriber;
  const dialog = useRef<HTMLDialogElement>(null);
  const [categories, setCategories] = useState<Category[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [checked, setChecked] = useState(() => new Set(approving ? [] : target.share.categories.map((category) => category.id)));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string>();
  // 그 사이 삭제된 카테고리는 보내지 않는다
  const categoryIds = (categories ?? []).filter((category) => checked.has(category.id)).map((category) => category.id);
  const stopping = !approving && !!categories && categoryIds.length === 0;

  async function load() {
    setLoadFailed(false);
    try {
      setCategories((await request<CategoryList>('GET', '/categories')).categories);
    } catch {
      setLoadFailed(true);
    }
  }

  useEffect(() => {
    dialog.current!.showModal();
    load();
  }, []);

  function toggle(id: number) {
    const next = new Set(checked);
    if (!next.delete(id)) next.add(id);
    setChecked(next);
  }

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    setFailed(undefined);
    setSaving(true);
    try {
      if (approving) await request('POST', `/share-requests/${target.request.id}/approve`, { categoryIds });
      else await request('PUT', `/shares/${target.share.id}/categories`, { categoryIds });
      dialog.current?.close();
      onSaved();
    } catch (caught) {
      const { status, errors } = caught as ApiError;
      if (status === 404 || status === 409) {
        dialog.current?.close();
        onGone(errors[0]?.message ?? SAVE_FAILED);
      } else {
        setFailed(SAVE_FAILED);
        setSaving(false);
      }
    }
  }

  return (
    <dialog ref={dialog} className="dialog" aria-labelledby="share-categories-title" onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="dialog-head"><h2 id="share-categories-title">{approving ? '공유 요청 승인' : '공개 카테고리 변경'}</h2></div>
        <div className="dialog-body">
          <div className="share-text">
            {person.displayName} ({person.email})
            {approving && <div>{target.request.reason}</div>}
          </div>
          {loadFailed ? <LoadStatus failed="카테고리를" onRetry={load} /> : !categories ? <LoadStatus /> : (
            <fieldset className="share-checks">
              <legend>{approving ? '공개할 카테고리 (하나 이상)' : '공개할 카테고리'}</legend>
              {categories.map((category) => (
                <label className="check" key={category.id}>
                  <input type="checkbox" checked={checked.has(category.id)} onChange={() => toggle(category.id)} />
                  {category.name}
                  {category.isDefault && <span className="hint">카테고리를 지정하지 않은 일정 포함</span>}
                </label>
              ))}
              <p className="share-text">고른 카테고리에 앞으로 추가하는 일정도 공개됩니다.</p>
            </fieldset>
          )}
          {stopping && <p className="share-text error" role="alert">모두 제외하면 공유가 종료됩니다. 다시 보여주려면 상대방이 새로 요청해야 합니다.</p>}
          {failed && <div className="error" role="alert">{failed}</div>}
        </div>
        <div className="dialog-foot">
          <button type="button" className="button-text" onClick={() => dialog.current?.close()}>취소</button>
          <button type="submit" className="button button-primary" disabled={saving || !categories || (approving && categoryIds.length === 0)}>
            {approving ? '승인' : stopping ? '공유 중지' : '저장'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
