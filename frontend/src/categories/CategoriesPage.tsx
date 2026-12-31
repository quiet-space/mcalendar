// W-06
import { useEffect, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { ApiError, request, SAVE_FAILED } from '../api.ts';
import { LoadStatus } from '../LoadStatus.tsx';
import { TopBar } from '../SidePanel.tsx';
import type { Category, CategoryInput, CategoryList } from '../types.ts';
import { DeleteCategoryDialog } from './DeleteCategoryDialog.tsx';

export function CategoriesPage() {
  const [categories, setCategories] = useState<Category[]>();
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<number>();
  const [edited, setEdited] = useState<number>(); // 입력란을 닫은 줄. 그 줄의 [이름 변경]으로 포커스를 돌린다
  const [deleting, setDeleting] = useState<number>();

  // 다시 불러올 때는 목록을 그대로 두고 바꿔 끼운다
  async function load() {
    setFailed(false);
    try {
      setCategories((await request<CategoryList>('GET', '/categories')).categories);
    } catch {
      setFailed(true);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function closeEditor(id: number) {
    setEditing((current) => (current === id ? undefined : current));
    setEdited(document.activeElement?.id === 'new-category' ? undefined : id);
  }

  return (
    <>
      <TopBar>
        <h1 className="screen-name">카테고리</h1>
      </TopBar>
      {failed ? <LoadStatus failed="카테고리를" onRetry={load} /> : !categories ? <LoadStatus /> : (
        <div className="page page-narrow">
          <NameForm onSaved={load} onStale={load} />
          <ul className="category-list">
            {categories.map(({ id, name, isDefault }) => (
              <li key={id}>
                {editing === id ? (
                  <NameForm category={{ id, name }} onSaved={() => { closeEditor(id); load(); }} onStale={load} onCancel={() => closeEditor(id)} />
                ) : (
                  <>
                    <span id={`category-${id}`} className="category-name">{name}</span>
                    {!isDefault && (
                      <>
                        <button type="button" className="button-text" aria-describedby={`category-${id}`} autoFocus={edited === id} onClick={() => setEditing(id)}>이름 변경</button>
                        <button type="button" className="button-text" aria-describedby={`category-${id}`} onClick={() => setDeleting(id)}>삭제</button>
                      </>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {deleting !== undefined && <DeleteCategoryDialog id={deleting} onClose={() => setDeleting(undefined)} onChanged={load} />}
    </>
  );
}

type NameFormProps = {
  category?: { id: number; name: string }; // 없으면 추가
  onSaved(): void;
  /** 다른 화면에서 바뀌어 목록이 낡았다(404, 409) */
  onStale(): void;
  onCancel?(): void;
};

function NameForm({ category, onSaved, onStale, onCancel }: NameFormProps) {
  const [error, setError] = useState<ApiError>();
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const messages = error?.messagesFor('name') ?? [];
  const id = category ? `rename-${category.id}` : 'new-category';

  /** 저장하는 사이 다른 입력란으로 옮겨 갔으면 입력을 가로채지 않는다 */
  function focusInput() {
    if (!document.activeElement?.matches('input')) input.current?.focus();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body: CategoryInput = { name: input.current!.value };
    setError(undefined);
    setSaving(true);
    try {
      await (category ? request('PATCH', `/categories/${category.id}`, body) : request('POST', '/categories', body));
      form.reset();
      focusInput();
      onSaved();
    } catch (caught) {
      const failure = caught as ApiError;
      setError(failure);
      focusInput();
      if (failure.status === 404 || failure.status === 409) onStale();
    }
    setSaving(false);
  }

  return (
    <form className="field name-form" onSubmit={handleSubmit} noValidate>
      {!category && <label htmlFor={id}>새 카테고리 이름</label>}
      {error && !messages.length && <span className="error" role="alert">{SAVE_FAILED}</span>}
      <div className="name-row">
        <input
          ref={input}
          id={id}
          aria-label={category && '카테고리 이름'}
          aria-invalid={messages.length > 0}
          aria-describedby={messages.length ? `${id}-error` : undefined}
          defaultValue={category?.name}
          autoFocus={!!category}
          autoComplete="off"
          onKeyDown={(event) => event.key === 'Escape' && !event.nativeEvent.isComposing && !saving && onCancel?.()}
        />
        {onCancel && <button type="button" className="button-text" disabled={saving} onClick={onCancel}>취소</button>}
        <button type="submit" className={category ? 'button' : 'button button-primary'} disabled={saving}>{category ? '저장' : '추가'}</button>
      </div>
      {messages.length > 0 && <span id={`${id}-error`} className="error" role="alert">{messages.join(' ')}</span>}
    </form>
  );
}
