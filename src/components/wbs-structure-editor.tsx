'use client';
import { useState } from 'react';
import { useStore } from '@/lib/store';
import { uid, type WbsItem } from '@/lib/domain';
import { Button } from './ui/button';
import { Field, Notice } from './ui/primitives';

export function WbsStructureEditor({
  item,
  level = item?.level ?? 2,
  close,
}: {
  item?: WbsItem;
  level?: 1 | 2;
  close: () => void;
}) {
  const { state, act, busy } = useStore();
  const [message, setMessage] = useState('');
  const [deleting, setDeleting] = useState(false);
  const parents = state.wbsItems
    .filter((x) => x.level === level - 1)
    .sort((a, b) => a.order - b.order);
  const title = level === 1 ? '大工程名' : '中工程名';
  const affected = new Set(item ? [item.id] : []);
  for (let depth = 0; depth < 2; depth++)
    state.wbsItems.forEach((x) => {
      if (x.parentId && affected.has(x.parentId)) affected.add(x.id);
    });
  return (
    <>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          setMessage('');
          try {
            await act({
              type: 'wbsStructure',
              payload: {
                operation: item ? 'update' : 'create',
                id: item?.id ?? uid(),
                level,
                parentId: item?.parentId ?? form.get('parentId'),
                title: form.get('title'),
                description: form.get('description'),
                pointValue: Number(form.get('pointValue')),
                deadline: form.get('deadline'),
                startDate: form.get('startDate'),
              },
            });
            close();
          } catch (error) {
            setMessage((error as Error).message);
          }
        }}
      >
        {!item && level > 1 && (
          <Field label={level === 2 ? '大工程' : '中工程'}>
            <select
              aria-label={level === 2 ? '大工程' : '中工程'}
              name="parentId"
              required
              defaultValue={parents[0]?.id}
            >
              {parents.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.wbsCode} {p.title}
                </option>
              ))}
            </select>
          </Field>
        )}
        {!item && <p>WBS番号は親工程内の末尾に自動で付けます。</p>}
        <Field label={title}>
          <input name="title" defaultValue={item?.title ?? ''} required maxLength={20000} />
        </Field>
        <Field label="説明・達成条件">
          <textarea
            name="description"
            defaultValue={item?.description ?? ''}
            maxLength={20000}
            rows={3}
          />
        </Field>
        {level === 2 && (
          <Field label="総ポイント">
            <input
              name="pointValue"
              type="number"
              min={1}
              max={100000000}
              step={1}
              required
              defaultValue={item?.pointValue ?? 50}
            />
          </Field>
        )}
        <div className="form-grid">
          <Field label="開始日（任意）">
            <input name="startDate" type="date" defaultValue={item?.startDate ?? ''} />
          </Field>
          <Field label="期限">
            <input name="deadline" type="date" defaultValue={item?.deadline ?? ''} />
          </Field>
        </div>
        <p className="help-text">
          ポイントは中工程に設定します。獲得済みポイントは、工程の編集・削除では変わりません。
        </p>
        <Button type="submit" disabled={busy || (!item && level > 1 && !parents.length)}>
          保存
        </Button>
      </form>
      {item && (
        <section className="detail-section">
          {!deleting ? (
            <Button variant="outline" disabled={busy} onClick={() => setDeleting(true)}>
              この工程を削除
            </Button>
          ) : (
            <>
              <p>
                「{item.title}」{affected.size > 1 ? `と子工程（合計${affected.size}件）` : ''}
                を削除します。他の工程からの前提リンクも解除します。終了報告・獲得済みポイント・支払履歴は残ります。
              </p>
              <Button variant="outline" disabled={busy} onClick={() => setDeleting(false)}>
                キャンセル
              </Button>
              <Button
                disabled={busy}
                onClick={async () => {
                  setMessage('');
                  try {
                    await act({
                      type: 'wbsStructure',
                      payload: { operation: 'delete', id: item.id },
                    });
                    close();
                  } catch (error) {
                    setMessage((error as Error).message);
                  }
                }}
              >
                削除する
              </Button>
            </>
          )}
        </section>
      )}
      <Notice text={message} />
    </>
  );
}
