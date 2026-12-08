'use client';
import { useState } from 'react';
import { useStore } from '@/lib/store';
import { uid, canManage, type WbsItem } from '@/lib/domain';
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
  const { state, user, act, busy } = useStore();
  const [message, setMessage] = useState('');
  const [deleting, setDeleting] = useState(false);
  const parents = state.wbsItems
    .filter((x) => x.level === level - 1 && !x.archived)
    .sort((a, b) => a.order - b.order);
  const title = level === 1 ? '大工程名' : '中工程名';
  const [archiving, setArchiving] = useState(false);
  const affected = new Set(item ? [item.id] : []);
  for (let depth = 0; depth < 2; depth++)
    state.wbsItems.forEach((x) => {
      if (x.parentId && affected.has(x.parentId)) affected.add(x.id);
    });
  // 報酬条件が紐づく工程（子工程を含む）は削除できず、アーカイブのみ可能です。
  const anchored = state.termAnchors.filter((a) => affected.has(a.missionId));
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
                pointValue: canManage(user)
                  ? Number(form.get('pointValue'))
                  : (item?.pointValue ?? 50),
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
        {level === 2 && canManage(user) && (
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
        {canManage(user) && (
          <p className="help-text">
            ここで設定する総ポイントは工程の目安です。報酬の条件（担当者・ポイント・達成条件）は「報酬」画面で別に提示し、工程を編集しても提示済みの条件・確定済みのポイントは変わりません。
          </p>
        )}
        <Button type="submit" disabled={busy || (!item && level > 1 && !parents.length)}>
          保存
        </Button>
      </form>
      {item && !item.archived && (
        <section className="detail-section">
          {!archiving ? (
            <Button variant="outline" disabled={busy} onClick={() => setArchiving(true)}>
              この工程をアーカイブ
            </Button>
          ) : (
            <>
              <p>
                「{item.title}」{affected.size > 1 ? `と子工程（合計${affected.size}件）` : ''}
                を一覧から隠します。報酬条件・提出・確定済みのポイント・明細はそのまま残ります。
              </p>
              <Button variant="outline" disabled={busy} onClick={() => setArchiving(false)}>
                キャンセル
              </Button>
              <Button
                disabled={busy}
                onClick={async () => {
                  setMessage('');
                  try {
                    await act({
                      type: 'wbsStructure',
                      payload: { operation: 'archive', id: item.id },
                    });
                    close();
                  } catch (error) {
                    setMessage((error as Error).message);
                  }
                }}
              >
                アーカイブする
              </Button>
            </>
          )}
        </section>
      )}
      {item && (
        <section className="detail-section">
          {anchored.length > 0 ? (
            <p className="help-text">
              報酬条件が紐づく工程（{anchored.length}
              件）は、記録を残すため削除できません。「アーカイブ」を使ってください。
            </p>
          ) : !deleting ? (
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
