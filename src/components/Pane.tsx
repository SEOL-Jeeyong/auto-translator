import { useEffect, useRef, useState } from 'react';
import type { PaneState, Message } from '../types';
import { SUPPORTED_LANGUAGES } from '../types';
import { Keyboard, Trash2, Volume2 } from 'lucide-react';
import { speakWithMicPause } from '../utils/speech';

interface PaneProps {
  pane: PaneState;
  fontSize: number;
  messages: Message[];
  onLangChange: (lang: string) => void;
  selectedLangs: string[];
  isInputPane?: boolean;
  interimText?: string;
  onEditMessage?: (timestamp: number, newText: string) => void;
  isListening?: boolean;
  micLevel?: number;
  isInputTargetActive?: boolean;
  onSelectInputTarget?: () => void;
  onClearMessages?: () => void;
}

export default function Pane({ pane, fontSize, messages, onLangChange, selectedLangs, isInputPane = false, interimText = '', onEditMessage, isListening = false, micLevel = 0, isInputTargetActive = true, onSelectInputTarget, onClearMessages }: PaneProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  
  // 편집 모드 상태
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  // 사용자가 명시적으로 타이핑 모드로 전환했는지 여부 (초기 기본값은 '음성' 위치)
  const [enteredTyping, setEnteredTyping] = useState(false);

  useEffect(() => {
    if (!isInputPane) return;
    const handleFocusTyping = () => {
      if (isInputTargetActive) {
        setEnteredTyping(true);
      }
    };
    const handleToggleMic = () => {
      if (isInputTargetActive) {
        setEnteredTyping(false);
      }
    };
    window.addEventListener('focusTypingInput', handleFocusTyping);
    window.addEventListener('toggleMic', handleToggleMic);
    return () => {
      window.removeEventListener('focusTypingInput', handleFocusTyping);
      window.removeEventListener('toggleMic', handleToggleMic);
    };
  }, [isInputPane, isInputTargetActive]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (!editingId) {
      scrollToBottom();
    }
  }, [messages, editingId]);

  const handleToggleInputMode = () => {
    if (!isInputTargetActive) {
      setEnteredTyping(false);
      onSelectInputTarget?.();
    } else if (isListening) {
      setEnteredTyping(true);
      window.dispatchEvent(new Event('focusTypingInput'));
    } else {
      setEnteredTyping(false);
      window.dispatchEvent(new Event('toggleMic'));
    }
  };

  const handleContainerClick = () => {
    if (isInputPane && !editingId) {
      handleToggleInputMode();
    }
  };

  const handleSaveEdit = (msg: Message) => {
    if (editText.trim() && editText !== msg.translatedText && onEditMessage) {
      onEditMessage(msg.timestamp, editText.trim());
    }
    setEditingId(null);
  };

  const speak = (text: string, lang: string) => {
    speakWithMicPause(text, lang);
  };

  return (
    <div 
      className={`flex flex-col h-full rounded-2xl border overflow-hidden transition-colors ${
        isInputPane && !editingId
          ? 'border-sky-300 bg-sky-200/75 cursor-pointer hover:bg-sky-200 dark:border-sky-400/60 dark:bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.18),transparent_65%),linear-gradient(180deg,#121c2e_0%,#0f1420_100%)] dark:hover:border-sky-400/80 dark:shadow-[0_0_24px_rgba(56,189,248,0.08)]' 
          : isInputPane 
            ? 'border-sky-300 bg-sky-200/75 dark:border-sky-400/60 dark:bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.18),transparent_65%),linear-gradient(180deg,#121c2e_0%,#0f1420_100%)] dark:shadow-[0_0_24px_rgba(56,189,248,0.08)]'
            : 'border-slate-200 bg-white dark:border-slate-700/80 dark:bg-[#121620]'
      }`}
      onClick={handleContainerClick}
    >
      {/* Pane Header (세로배치 시 우측 고정단어/문장 헤더와 동일한 높이 52px 유지) */}
      <div className={`flex items-center justify-between gap-2 px-3 h-[52px] border-b shrink-0 ${
        isInputPane
          ? 'border-slate-100 bg-slate-50 dark:border-sky-400/25 dark:bg-[#11192a]/90'
          : 'border-slate-100 bg-slate-50 dark:border-slate-700/70 dark:bg-[#151a26]/90'
      }`}>
        <div className="flex items-center gap-2 min-w-0">
          <select 
            value={pane.targetLang}
            onChange={(e) => onLangChange(e.target.value)}
            className={`font-semibold text-sm rounded-lg border px-2.5 py-1 shadow-sm focus:outline-none focus:ring-2 cursor-pointer truncate transition-colors ${
              !pane.targetLang
                ? 'bg-white dark:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-400 dark:text-slate-500 focus:ring-blue-400'
                : isInputPane
                  ? 'bg-white dark:bg-slate-700 border-blue-300 dark:border-blue-600 text-blue-900 dark:text-blue-100 hover:border-blue-400 focus:ring-blue-500'
                  : 'bg-white dark:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 hover:border-slate-400 focus:ring-blue-400'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <option value="" disabled hidden>번역될 언어를 선택해주세요</option>
            {SUPPORTED_LANGUAGES.map(lang => {
              const isDisabled = selectedLangs.includes(lang.code) && lang.code !== pane.targetLang;
              return (
                <option 
                  key={lang.code} 
                  value={lang.code} 
                  disabled={isDisabled}
                  className={isDisabled ? 'text-slate-400 bg-slate-200 dark:text-slate-500 dark:bg-slate-800' : 'text-slate-800 dark:text-slate-200'}
                >
                  {isDisabled ? `🚫 ${lang.name}` : lang.name}
                </option>
              );
            })}
          </select>
        </div>

        {/* 통합 입력 상태 배지 + 전체 삭제 버튼 (파란 박스 위치) */}
        {isInputPane && (
          <div className="flex items-center gap-1.5 shrink-0">
            {onClearMessages && (
              <button
                type="button"
                disabled={messages.length === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  onClearMessages();
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border border-red-200 bg-white text-red-600 dark:border-red-800 dark:bg-slate-700 dark:text-red-400 transition-colors ${
                  messages.length > 0
                    ? 'hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer'
                    : 'cursor-not-allowed'
                }`}
                title="실시간 번역 전체 삭제"
                aria-label="실시간 번역 전체 삭제"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>전체 삭제</span>
              </button>
            )}
            {(() => {
              const isVoiceLive = isInputTargetActive && isListening;
              const isTypingOn = isInputTargetActive && !isListening && enteredTyping;
              return (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleInputMode();
                  }}
                  className={`relative inline-grid grid-cols-2 items-center p-[3px] rounded-full bg-slate-200/85 dark:bg-slate-900/75 border border-slate-300/60 dark:border-slate-700/80 shadow-[inset_0_1px_3px_rgba(15,23,42,0.16)] dark:shadow-[inset_0_2px_4px_rgba(0,0,0,0.55)] shrink-0 cursor-pointer transition-opacity ${
                    isInputTargetActive ? 'opacity-100' : 'opacity-65 hover:opacity-90'
                  }`}
                  aria-label="실시간 번역 음성·타이핑 전환"
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc(50%-3px)] rounded-full transition-all duration-200 ease-out motion-reduce:transition-none ${
                      isInputTargetActive
                        ? 'bg-blue-600 dark:bg-blue-500 shadow-[0_2px_5px_rgba(37,99,235,0.35),inset_0_1px_0_rgba(255,255,255,0.35)]'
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
            })()}
          </div>
        )}
      </div>

      {/* Pane Content */}
      <div 
        className="flex-1 overflow-y-auto p-3 space-y-1.5 relative"
        style={{ fontSize: `${fontSize}px` }}
      >
        {!pane.targetLang && (
          <div className="absolute inset-0 flex items-center justify-center text-slate-400 dark:text-slate-500 font-medium">
            번역될 언어를 선택해주세요
          </div>
        )}

        {isInputPane && pane.targetLang && messages.length === 0 && !interimText && (() => {
          const isVoiceLive = isInputTargetActive && isListening;
          const isTypingOn = isInputTargetActive && !isListening && enteredTyping;
          return (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-center px-3 text-sky-900/80 dark:text-sky-200/85">
              <div className={`relative inline-grid grid-cols-2 items-center p-[3px] min-w-[148px] rounded-full bg-slate-900/10 dark:bg-black/45 shadow-[inset_0_1px_3px_rgba(15,23,42,0.18)] dark:shadow-[inset_0_2px_4px_rgba(0,0,0,0.55)] transition-opacity ${
                isInputTargetActive ? 'opacity-100' : 'opacity-60'
              }`}>
                <span
                  aria-hidden="true"
                  className={`absolute top-[3px] bottom-[3px] left-[3px] w-[calc(50%-3px)] rounded-full transition-all duration-200 ease-out motion-reduce:transition-none ${
                    isInputTargetActive
                      ? 'bg-blue-600 dark:bg-blue-500 shadow-[0_2px_5px_rgba(37,99,235,0.35),inset_0_1px_0_rgba(255,255,255,0.35)]'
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
        })()}
        
        {messages.map((msg, idx) => {
          const isLatest = idx === messages.length - 1;
          const isEditing = editingId === msg.id;
          
          return (
            <div 
              key={msg.id} 
              data-timestamp={msg.timestamp}
              className={`group flex items-start justify-between px-3 py-1.5 rounded-lg transition-colors ${
                isLatest
                  ? 'bg-blue-200/85 border-2 border-blue-400 shadow-sm dark:bg-[#182942] dark:border-sky-400/80 dark:shadow-[0_0_16px_rgba(56,189,248,0.16)]'
                  : isInputPane
                    ? 'bg-white border-2 border-sky-300/90 shadow-sm hover:bg-sky-50 dark:bg-[#161f30] dark:border-sky-400/40 dark:hover:bg-[#1a263b]'
                    : 'border-2 border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <div className={`flex-1 whitespace-pre-wrap break-words tracking-wide ${
                isLatest 
                  ? 'text-slate-900 dark:text-white font-semibold' 
                  : 'text-slate-700 dark:text-slate-300 font-medium'
              }`}>
                {isEditing ? (
                  <textarea
                    autoFocus
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    onBlur={() => handleSaveEdit(msg)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSaveEdit(msg);
                      }
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    onClick={(e) => e.stopPropagation()}
                    ref={(el) => {
                      if (el) {
                        el.style.height = 'auto';
                        el.style.height = (el.scrollHeight) + 'px';
                      }
                    }}
                    className="w-full bg-white dark:bg-slate-700 border border-blue-400 rounded px-2 py-1 outline-none focus:ring-2 focus:ring-blue-500 resize-none overflow-hidden leading-snug font-medium"
                    rows={1}
                  />
                ) : (
                  <span 
                    onClick={(e) => {
                      if (isInputPane) {
                        e.stopPropagation(); // 마이크 토글 방지
                        setEditingId(msg.id);
                        setEditText(msg.translatedText);
                      }
                    }}
                    className={isInputPane ? "cursor-text hover:bg-black/5 dark:hover:bg-white/5 rounded px-1 -ml-1 transition-colors block leading-snug" : "leading-snug"}
                    title={isInputPane ? "클릭하여 수정하기" : ""}
                  >
                    {msg.translatedText}
                  </span>
                )}
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation(); // 입력창 클릭(마이크 토글) 방지
                  speak(msg.translatedText, pane.targetLang);
                }}
                className="ml-3 p-1.5 text-slate-400 hover:text-blue-500 hover:bg-blue-100 dark:hover:bg-blue-900/50 rounded-full opacity-0 group-hover:opacity-100 transition-all focus:opacity-100 shrink-0"
                title="음성으로 듣기"
              >
                <Volume2 className="w-5 h-5" />
              </button>
            </div>
          );
        })}

        {/* Interim Text (Only for Input Pane) */}
        {isInputPane && interimText && (
          <div className="px-3 py-1.5 bg-slate-100 dark:bg-slate-700/50 rounded-lg animate-pulse mt-1">
            <p className="text-slate-600 dark:text-slate-300 italic font-medium leading-snug tracking-wide">
              {interimText}
            </p>
          </div>
        )}

        {/* Auto-scroll target */}
        <div ref={messagesEndRef} />
      </div>
    </div>
  );
}
