import { useState } from 'react';
import type { Theme } from '../context/ThemeContext';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import type { MemoryV3ViewerItem } from '../lib/memoryV3Viewer';
import { formatMemoryRecordedOrUpdated } from '../lib/memoryV3Formatting';

const VISIBLE_PER_GROUP = 5;
const UNCATEGORIZED_GROUP_KEY = '__uncategorized__';
const UNCATEGORIZED_LABEL = 'Разное';

/** Список подтверждённых записей "умной" памяти, сгруппированный по теме
 * (переданной вызывающим экраном через topicLabels, свой набор для памяти
 * беседы и для сквозной памяти) — посмотреть и удалить. Записи без темы
 * (ещё не разобраны разовым проходом нейросети) попадают в отдельную
 * группу "Разное" в конце. Каждая группа показывает только 5 самых свежих
 * записей (сервер уже отдаёт их в этом порядке), остальное — за кнопкой
 * "Показать ещё". Чувствительные записи по умолчанию свёрнуты. */
export function MemoryV3ItemList({
  items,
  theme,
  cardBase,
  onDelete,
  readOnly = false,
  plain = false,
  grouped = true,
  emptyMessage,
  topicLabels,
}: {
  items: MemoryV3ViewerItem[];
  theme: Theme;
  cardBase: string;
  onDelete?: (item: MemoryV3ViewerItem) => void;
  readOnly?: boolean;
  plain?: boolean;
  grouped?: boolean;
  emptyMessage: string;
  topicLabels: Record<string, string>;
}) {
  const [visibility, setVisibility] = useState<Map<string, boolean>>(new Map());
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  if (items.length === 0) {
    return (
      <div className={plain ? "py-3" : `${cardBase} px-4 py-3.5`}>
        <p className={`${theme.textMuted} text-sm font-light leading-relaxed`}>{emptyMessage}</p>
      </div>
    );
  }

  const groups = !grouped ? [{ key: 'all', label: '', groupItems: items }] : [
    ...Object.keys(topicLabels).map((topic) => ({
      key: topic,
      label: topicLabels[topic],
      groupItems: items.filter((item) => item.topic === topic),
    })),
    {
      key: UNCATEGORIZED_GROUP_KEY,
      label: UNCATEGORIZED_LABEL,
      groupItems: items.filter(
        (item) => item.topic === null || !Object.prototype.hasOwnProperty.call(topicLabels, item.topic),
      ),
    },
  ].filter((group) => group.groupItems.length > 0);

  return (
    <div className={plain ? "space-y-6" : "space-y-3"}>
      {groups.map(({ key, label, groupItems }) => {
        const isExpanded = expandedGroups.has(key);
        const visibleItems = isExpanded ? groupItems : groupItems.slice(0, VISIBLE_PER_GROUP);
        const hiddenCount = groupItems.length - visibleItems.length;
        return (
          <div key={key} className="space-y-1.5">
            {grouped && <p className={plain ? `${theme.textPrimary} text-sm font-medium` : `${theme.textMuted} text-[11px] font-light px-1 opacity-80`}>
              {label}
            </p>}
            <ul className={plain ? "" : "space-y-1.5"}>
              {visibleItems.map((item) => {
                const isSensitive = item.sensitivity === 'sensitive';
                const isRevealed = visibility.get(item.memoryKey) ?? !isSensitive;
                const timing = formatMemoryRecordedOrUpdated(item);
                return (
                  <li key={item.memoryKey} className={`${plain ? `border-b last:border-b-0 ${theme.border} py-3` : `${cardBase} px-4 py-3`} flex items-center justify-between gap-2`}>
                    <div className="flex-1 min-w-0">
                      {!isRevealed ? (
                        <p className={`${theme.textMuted} text-sm font-light`}>
                          {isSensitive ? 'Чувствительная запись' : 'Запись скрыта'}
                        </p>
                      ) : (
                        <p className={`${theme.textPrimary} text-sm font-light`}>{item.claim}</p>
                      )}
                      {timing && (
                        <p className={`${theme.textMuted} text-[11px] font-light opacity-70 mt-0.5`}>
                          {timing}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button data-usage-id="MemoryV3ItemList.button.1" type="button" aria-expanded={isRevealed}
                        onClick={() => setVisibility((prev) => new Map(prev).set(item.memoryKey, !isRevealed))}
                        className={`${theme.textMuted} text-xs font-light whitespace-nowrap py-1 opacity-80 hover:opacity-100 transition-opacity`}>
                        {isRevealed ? 'Скрыть' : 'Показать'}
                      </button>
                    {!readOnly && onDelete && (
                      <ConfirmDeleteButton theme={theme} onConfirm={() => onDelete(item)} />
                    )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {hiddenCount > 0 && (
              <button data-usage-id="MemoryV3ItemList.button.2"
                type="button"
                onClick={() => setExpandedGroups((prev) => new Set(prev).add(key))}
                className={`${theme.textMuted} text-xs font-light px-1`}
              >
                Показать ещё {hiddenCount}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
