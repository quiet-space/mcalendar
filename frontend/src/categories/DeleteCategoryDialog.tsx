// DL-07
import { useEffect, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { ApiError, request, SAVE_FAILED } from '../api.ts';
import { LoadStatus } from '../LoadStatus.tsx';
import type { CategoryList, Person, ShareList } from '../types.ts';

type Props = { id: number; onClose(): void; onChanged(): void };
type Effect = { name: string; newViewers: Person[]; ended: Person[] };

const label = ({ displayName, email }: Person) => `${displayName} (${email})`;

// 받침에 맞는 조사. 서버의 중복 이름 문구도 같은 방식이다
function particle(name: string) {
  const syllable = name.charCodeAt(name.length - 1) - 0xac00;
  return syllable >= 0 && syllable <= 11171 && syllable % 28 > 0 ? '을' : '를';
}

export function DeleteCategoryDialog({ id, onClose, onChanged }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [effect, setEffect] = useState<Effect>(); // 없으면 삭제할 수 없다. 경고 없이 지우지 않는다
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  async function load() {
    setLoadFailed(false);
    try {
      const [{ categories }, { sharing }] = await Promise.all([request<CategoryList>('GET', '/categories'), request<ShareList>('GET', '/shares')]);
      const target = categories.find((category) => category.id === id);
      if (!target) { // 다른 화면에서 이미 삭제했다
        dialog.current?.close();
        onChanged();
        return;
      }
      const defaultId = categories.find((category) => category.isDefault)!.id;
      const shows = (share: ShareList['sharing'][number], categoryId: number) => share.categories.some((category) => category.id === categoryId);
      setEffect({
        name: target.name,
        // 속한 일정은 '기본'으로 옮겨진다(CA-5). 이미 이 카테고리를 보던 사람에게는 새 공개가 아니다
        newViewers: sharing.filter((share) => shows(share, defaultId) && !shows(share, id)).map((share) => share.subscriber),
        // SH-9, (임시) WQ4
        ended: sharing.filter((share) => share.categories.every((category) => category.id === id)).map((share) => share.subscriber),
      });
    } catch {
      setLoadFailed(true);
    }
  }

  useEffect(() => {
    dialog.current!.showModal();
    load();
  }, []);

  // 저장 중에 Esc로 닫아도 결과는 목록에 반영한다. 닫힌 뒤에는 ref가 null이다
  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveFailed(false);
    setSaving(true);
    try {
      await request('DELETE', `/categories/${id}`);
    } catch (error) {
      if ((error as ApiError).status !== 404) {
        setSaveFailed(true);
        setSaving(false);
        return;
      }
    }
    dialog.current?.close();
    onChanged();
  }

  return (
    <dialog ref={dialog} className="dialog delete-category" aria-labelledby="delete-category-title" onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="dialog-head"><h2 id="delete-category-title">카테고리 삭제</h2></div>
        <div className="dialog-body">
          {loadFailed ? <LoadStatus failed="공유를" onRetry={load} /> : !effect ? <LoadStatus /> : (
            <>
              <p>'{effect.name}'{particle(effect.name)} 삭제하면 속한 일정이 '기본'으로 옮겨집니다.</p>
              {effect.newViewers.length > 0 && (
                <div className="error">
                  <p>'기본'이 공유 중이라 옮겨진 일정이 다음 사람에게 새로 공개됩니다.</p>
                  <ul className="subscribers" tabIndex={0}>
                    {effect.newViewers.map((person) => <li key={person.email}>{label(person)}</li>)}
                  </ul>
                </div>
              )}
              {effect.ended.map((person) => <p key={person.email} className="error">{label(person)}에 대한 공유가 종료됩니다.</p>)}
            </>
          )}
          {saveFailed && <div className="error" role="alert">{SAVE_FAILED}</div>}
        </div>
        <div className="dialog-foot">
          <button type="button" className="button-text" onClick={() => dialog.current!.close()}>취소</button>
          {/* (임시) SQ5: '기본'이 공유 중이 아니어도 확인을 받는다 */}
          <button type="submit" className="button button-primary" disabled={!effect || saving}>{effect?.newViewers.length ? '삭제하고 공개' : '삭제'}</button>
        </div>
      </form>
    </dialog>
  );
}
