import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Keyboard, Pin, Trash2, Volume2, X } from 'lucide-react';
import type { LayoutMode, PaneState, PinnedKeyword, SplitDirection } from '../types';
import { speakWithMicPause as speakText } from '../utils/speech';

interface PinnedKeywordsBarProps {
  keywords: PinnedKeyword[];
  panes: PaneState[];
  layoutMode: LayoutMode;
  splitDirection: SplitDirection;
  sourceLang: string;
  fontSize: number;
  isActive: boolean;
  isListening?: boolean;
  micLevel?: number;
  onSelect: () => void;
  onRemoveKeyword: (id: string) => void;
  onClearKeywords: () => void;
  onToggleCollapse?: () => void;
}

export default function PinnedKeywordsBar({
  keywords,
  panes,
  layoutMode,
  splitDirection,
  sourceLang,
  fontSize,
  isActive,
  isListening = false,
  micLevel = 0,
  onSelect,
  onRemoveKeyword,
  onClearKeywords,
  onToggleCollapse,
}: PinnedKeywordsBarProps) {
  const isVerticalColumns = splitDirection === 'vertical';

  // 실시간 번역(TranslatorGrid)과 정확히 동일한 열/행 그리드 및 gap-4 사용
  const gridClass = isVerticalColumns
    ? layoutMode === 2 ? 'grid-cols-2'
      : layoutMode === 3 ? 'grid-cols-3'
      : layoutMode === 4 ? 'grid-cols-2 lg:grid-cols-4'
      : 'grid-cols-2 lg:grid-cols-5'
    : layoutMode === 2 ? 'grid-cols-1 grid-rows-2'
      : layoutMode === 3 ? 'grid-cols-1 grid-rows-3'
      : layoutMode === 4 ? 'grid-cols-1 grid-rows-4'
      : 'grid-cols-1 grid-rows-5';

  const keywordFontSize = Math.max(14, Math.min(28, fontSize));
  const columnRefs = useRef<Record<string, HTMLDivElement | null>>({});
  // 사용자가 명시적으로 타이핑 모드로 전환했는지 여부 (초기 기본값은 '음성' 위치)
  const [enteredTyping, setEnteredTyping] = useState(false);

  // 고정단어/문장이 추가되거나 배치가 바뀔 때 모든 언어 칸 스크롤을 맨 아래(최신 항목)로 이동
  useEffect(() => {
    Object.values(columnRefs.current).forEach((el) => {
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    });
  }, [keywords.length, splitDirection, layoutMode]);

  const handleSectionClick = () => {
    if (!isActive || !isListening) {
      // 비활성 상태에서 첫 클릭하거나, 타이핑 모드(마이크 꺼짐)에서 다시 클릭: 음성 모드(녹음)로 전환
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl?.dataset?.mainTypingInput === 'true') {
        activeEl.blur();
      }
      setEnteredTyping(false);
      onSelect();
      return;
    }
    // 이미 음성 모드에서 한 번 더 클릭: 타이핑 모드로 전환 (마이크 끄기 + 입력창 포커스 + 반짝임)
    setEnteredTyping(true);
    window.dispatchEvent(new Event('focusTypingInput'));
  };

  const renderStatusBadge = () => {
    const isVoiceLive = isActive && isListening;
    const isTypingOn = isActive && !isListening && enteredTyping;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          handleSectionClick();
        }}
        className={`relative inline-grid grid-cols-2 items-center p-[3px] rounded-full bg-slate-200/85 dark:bg-slate-900/75 border border-slate-300/60 dark:border-slate-700/80 shadow-[inset_0_1px_3px_rgba(15,23,42,0.16)] dark:shadow-[inset_0_2px_4px_rgba(0,0,0,0.55)] shrink-0 cursor-pointer transition-opacity ${
          isActive ? 'opacity-100' : 'opacity-65 hover:opacity-90'
        }`}
        aria-label="고정단어/문장 음성·타이핑 전환"
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc(50%-3px)] rounded-full transition-all duration-200 ease-out motion-reduce:transition-none ${
            isActive
              ? 'bg-emerald-600 dark:bg-emerald-500 shadow-[0_2px_5px_rgba(5,150,105,0.35),inset_0_1px_0_rgba(255,255,255,0.35)]'
              : 'bg-slate-400/75 dark:bg-slate-600/80 shadow-none'
          }`}
          style={{ transform: `translateX(${isTypingOn ? 100 : 0}%)` }}
        />
        <span
          className={`relative z-10 inline-flex items-center justify-center gap-1 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap transition-colors ${
            !isTypingOn ? 'text-white' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <span>음성</span>
          <span className="flex items-center justify-center space-x-[1.5px] h-[11px]" aria-hidden="true">
            <span
              className={`w-[2px] h-[11px] rounded-full origin-center transition-transform duration-75 ${
                !isTypingOn ? 'bg-white' : 'bg-current opacity-50'
              }`}
              style={{
                transform: `scaleY(${isVoiceLive ? 0.25 + Math.min(1, micLevel / 100) * 0.7 : 0.45})`,
              }}
            />
            <span
              className={`w-[2px] h-[11px] rounded-full origin-center transition-transform duration-75 ${
                !isTypingOn ? 'bg-white' : 'bg-current opacity-50'
              }`}
              style={{
                transform: `scaleY(${isVoiceLive ? 0.25 + Math.min(1, micLevel / 100) * 0.75 : 0.8})`,
              }}
            />
            <span
              className={`w-[2px] h-[11px] rounded-full origin-center transition-transform duration-75 ${
                !isTypingOn ? 'bg-white' : 'bg-current opacity-50'
              }`}
              style={{
                transform: `scaleY(${isVoiceLive ? 0.25 + Math.min(1, micLevel / 100) * 0.55 : 0.55})`,
              }}
            />
          </span>
        </span>
        <span
          className={`relative z-10 inline-flex items-center justify-center gap-1 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap transition-colors ${
            isTypingOn ? 'text-white' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <span>타이핑</span>
          <Keyboard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </span>
      </button>
    );
  };

  const hasInputPane = panes.some((p) => p.targetLang === sourceLang);

  return (
    <section
      onClick={handleSectionClick}
      className={`h-full min-h-0 rounded-2xl cursor-pointer transition-all ${
        isActive ? 'ring-2 ring-emerald-400/70' : ''
      }`}
      aria-label="고정단어/문장 표시창"
    >
      <div className={`grid ${gridClass} gap-4 h-full`}>
        {panes.map((pane, idx) => {
          const isInputPane = pane.targetLang === sourceLang;
          const isPrimaryHeader = isVerticalColumns
            ? isInputPane || (!hasInputPane && idx === 0)
            : idx === 0;
          const showHeader = isVerticalColumns || idx === 0;

          return (
            <div
              key={pane.id}
              className={`flex flex-col h-full min-h-0 rounded-2xl border overflow-hidden shadow-sm transition-colors ${
                isInputPane
                  ? 'bg-emerald-200/75 border-emerald-400 dark:border-emerald-400/60 dark:bg-[radial-gradient(ellipse_at_top,rgba(16,185,129,0.2),transparent_65%),linear-gradient(180deg,#0f211c_0%,#0f1420_100%)] dark:shadow-[0_0_24px_rgba(16,185,129,0.08)]'
                  : 'bg-white border-slate-200 dark:bg-[#121620] dark:border-slate-700/80'
              }`}
            >
              {showHeader && (
                <div
                  className={`flex items-center justify-between gap-2 px-3 h-[52px] border-b shrink-0 transition-colors ${
                    isActive && isPrimaryHeader
                      ? 'border-emerald-200 bg-emerald-50/90 dark:border-emerald-400/35 dark:bg-[#0e201b]/95'
                      : isPrimaryHeader
                        ? 'border-slate-100 bg-slate-50 dark:border-emerald-400/25 dark:bg-[#101c1a]/90'
                        : 'border-slate-100 bg-slate-50 dark:border-slate-700/70 dark:bg-[#151a26]/90'
                  }`}
                >
                  {isPrimaryHeader ? (
                    <>
                      <div className="flex items-center space-x-1.5 min-w-0">
                        <Pin
                          className={`w-4 h-4 shrink-0 ${
                            isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        />
                        <span className="text-sm font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap truncate">
                          고정단어/문장
                        </span>
                        <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap hidden sm:inline">
                          ({keywords.length}개)
                        </span>
                        {onToggleCollapse && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleCollapse();
                            }}
                            className="ml-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border border-emerald-300/80 bg-white/90 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/50 dark:bg-slate-800 dark:text-emerald-300 dark:hover:bg-emerald-950/60 transition-colors whitespace-nowrap shrink-0"
                            title="고정단어/문장 창 숨기기"
                            aria-label="고정단어/문장 창 숨기기"
                          >
                            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                            <span>숨기기</span>
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={keywords.length === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            onClearKeywords();
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border border-red-200 bg-white text-red-600 dark:border-red-800 dark:bg-slate-700 dark:text-red-400 transition-colors ${
                            keywords.length > 0
                              ? 'hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer'
                              : 'cursor-not-allowed'
                          }`}
                          title="고정단어/문장 전체 삭제"
                          aria-label="고정단어/문장 전체 삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>전체 삭제</span>
                        </button>
                        {renderStatusBadge()}
                      </div>
                    </>
                  ) : null}
                </div>
              )}

              <div
                ref={(el) => {
                  columnRefs.current[pane.id] = el;
                }}
                className="flex-1 min-h-0 flex flex-col items-start gap-1.5 p-2.5 overflow-y-auto"
              >
                {keywords.length === 0 ? (
                  isPrimaryHeader ? (() => {
                    const isVoiceLive = isActive && isListening;
                    const isTypingOn = isActive && !isListening && enteredTyping;
                    return (
                      <div className="pointer-events-none w-full h-full flex flex-col items-center justify-center gap-1.5 text-center px-3 text-emerald-900/80 dark:text-emerald-200/85">
                        <div className={`relative inline-grid grid-cols-2 items-center p-[3px] min-w-[148px] rounded-full bg-slate-900/10 dark:bg-black/45 shadow-[inset_0_1px_3px_rgba(15,23,42,0.18)] dark:shadow-[inset_0_2px_4px_rgba(0,0,0,0.55)] transition-opacity ${
                          isActive ? 'opacity-100' : 'opacity-60'
                        }`}>
                          <span
                            aria-hidden="true"
                            className={`absolute top-[3px] bottom-[3px] left-[3px] w-[calc(50%-3px)] rounded-full transition-all duration-200 ease-out motion-reduce:transition-none ${
                              isActive
                                ? 'bg-emerald-600 dark:bg-emerald-500 shadow-[0_2px_5px_rgba(5,150,105,0.35),inset_0_1px_0_rgba(255,255,255,0.35)]'
                                : 'bg-slate-400/75 dark:bg-slate-600/80 shadow-none'
                            }`}
                            style={{ transform: `translateX(${isTypingOn ? 100 : 0}%)` }}
                          />
                          <span
                            className={`relative z-10 px-3 py-1 text-xs font-bold whitespace-nowrap transition-colors ${
                              !isTypingOn ? 'text-white' : 'opacity-65'
                            }`}
                          >
                            음성
                          </span>
                          <span
                            className={`relative z-10 px-3 py-1 text-xs font-bold whitespace-nowrap transition-colors ${
                              isTypingOn ? 'text-white' : 'opacity-65'
                            }`}
                          >
                            타이핑
                          </span>
                        </div>
                        <span className="text-[11px] font-medium opacity-75">
                          {isVoiceLive ? '클릭하면 타이핑으로 전환' : '클릭하면 음성 인식 ON'}
                        </span>
                      </div>
                    );
                  })() : null
                ) : !pane.targetLang ? (
                  <span className="text-xs text-slate-400 dark:text-slate-500 p-1">언어 미선택</span>
                ) : (
                  keywords.map((kw) => {
                    const displayText =
                      pane.targetLang === kw.sourceLang
                        ? kw.text
                        : kw.translations[pane.targetLang] || '...';
                    return (
                      <span
                        key={kw.id}
                        style={{ fontSize: `${keywordFontSize}px` }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border font-semibold shadow-sm leading-snug max-w-full break-words transition-colors ${
                          isInputPane
                            ? 'bg-white border-emerald-300 text-slate-900 dark:bg-[#112420] dark:border-emerald-400/60 dark:text-white'
                            : 'bg-white border-emerald-300 text-slate-900 dark:bg-[#171e2b] dark:border-emerald-400/35 dark:text-slate-100'
                        }`}
                      >
                        <span>{displayText}</span>
                        {isInputPane && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveKeyword(kw.id);
                            }}
                            className="p-0.5 rounded text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0"
                            title="고정단어/문장 삭제"
                            aria-label={`${kw.text} 삭제`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            speakText(displayText, pane.targetLang);
                          }}
                          className="p-0.5 rounded text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:text-emerald-400 dark:hover:bg-emerald-950/40 transition-colors shrink-0"
                          title="음성으로 듣기"
                          aria-label={`${displayText} 음성으로 듣기`}
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      </span>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
