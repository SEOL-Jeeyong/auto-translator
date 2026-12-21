import { useState, useEffect, useCallback, useRef } from 'react';
import { AlertCircle, ChevronUp, GripHorizontal, GripVertical, Pin, X } from 'lucide-react';
import Header from './components/Header';
import TranslatorGrid from './components/TranslatorGrid';
import InputArea from './components/InputArea';
import PinnedKeywordsBar from './components/PinnedKeywordsBar';
import type { MicPermissionState } from './components/MicSetupModal';
import type { PaneState, LayoutMode, Message, SplitDirection, PinnedKeyword } from './types';

const MIC_DEVICE_STORAGE_KEY = 'translator_mic_device_id';
const PINNED_KEYWORDS_STORAGE_KEY = 'translator_pinned_keywords';
const SPLIT_RATIO_STORAGE_KEY = 'translator_main_split_ratio';
const DEFAULT_SPLIT_RATIO = 80;
const MIN_SPLIT_RATIO = 40;
const MAX_SPLIT_RATIO = 90;

// 정식 Google Chrome 브라우저 여부 판별 (웨일·엣지·오페라·브레이브 등 타 Chromium 계열 제외)
function isGenuineChrome(): boolean {
  if (typeof navigator === 'undefined') return true;
  const ua = navigator.userAgent;
  const hasChrome = /Chrome\//i.test(ua) || /CriOS\//i.test(ua);
  const isOtherChromium = /Whale|Edg|OPR|Opera|SamsungBrowser|YaBrowser|UCBrowser/i.test(ua);
  const isBrave = Boolean((navigator as Navigator & { brave?: unknown }).brave);
  return hasChrome && !isOtherChromium && !isBrave;
}

function App() {
  const [showChromeNotice, setShowChromeNotice] = useState<boolean>(() => !isGenuineChrome());
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(4);
  const [splitDirection, setSplitDirection] = useState<SplitDirection>('vertical');
  const [fontSize, setFontSize] = useState<number>(18);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(false);
  const [panes, setPanes] = useState<PaneState[]>(() => {
    const saved = localStorage.getItem('translator_panes');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // 기존 4분할 이하 데이터만 저장된 브라우저에서도 5분할 선택 시 5번째 창을 안전하게 추가
          if (parsed.length < 5) {
            const extra = Array.from({ length: 5 - parsed.length }, (_, i) => ({
              id: String(parsed.length + i + 1),
              targetLang: '',
            }));
            return [...parsed, ...extra];
          }
          return parsed;
        }
      } catch (e) {
        // parsing error fallback
      }
    }
    return [
      { id: '1', targetLang: 'ko' },
      { id: '2', targetLang: 'mn' },
      { id: '3', targetLang: 'my' },
      { id: '4', targetLang: '' },
      { id: '5', targetLang: '' },
    ];
  });

  // 언어 설정이 바뀔 때마다 브라우저에 저장
  useEffect(() => {
    localStorage.setItem('translator_panes', JSON.stringify(panes));
  }, [panes]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [sourceLang, setSourceLang] = useState<string>('ko');
  const [interimText, setInterimText] = useState<string>('');
  const [activeTarget, setActiveTarget] = useState<'messages' | 'keywords'>('messages');
  const [isKeywordsCollapsed, setIsKeywordsCollapsed] = useState<boolean>(false);

  // 고정 단어 목록 (브라우저 저장)
  const [pinnedKeywords, setPinnedKeywords] = useState<PinnedKeyword[]>(() => {
    const saved = localStorage.getItem(PINNED_KEYWORDS_STORAGE_KEY);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        // parsing error fallback
      }
    }
    return [];
  });

  useEffect(() => {
    localStorage.setItem(PINNED_KEYWORDS_STORAGE_KEY, JSON.stringify(pinnedKeywords));
  }, [pinnedKeywords]);

  // 상단 언어창과 하단 고정 단어창 비율 (상단 % 기준, 브라우저 저장)
  const [splitRatio, setSplitRatio] = useState<number>(() => {
    const saved = Number(localStorage.getItem(SPLIT_RATIO_STORAGE_KEY));
    if (Number.isFinite(saved) && saved >= MIN_SPLIT_RATIO && saved <= MAX_SPLIT_RATIO) {
      return saved;
    }
    return DEFAULT_SPLIT_RATIO;
  });
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const mainContainerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    localStorage.setItem(SPLIT_RATIO_STORAGE_KEY, String(splitRatio));
  }, [splitRatio]);

  // 드래그 리사이즈 이벤트 처리 (가로 배치: 상하 조절, 세로 배치: 좌우 조절)
  useEffect(() => {
    if (!isDraggingSplit) return;

    const handlePointerMove = (e: PointerEvent) => {
      const container = mainContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const rawPct =
        splitDirection === 'horizontal'
          ? rect.width > 0
            ? ((e.clientX - rect.left) / rect.width) * 100
            : DEFAULT_SPLIT_RATIO
          : rect.height > 0
            ? ((e.clientY - rect.top) / rect.height) * 100
            : DEFAULT_SPLIT_RATIO;
      const clamped = Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, Math.round(rawPct)));
      setSplitRatio(clamped);
    };

    const handlePointerUp = () => {
      setIsDraggingSplit(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isDraggingSplit, splitDirection]);

  const [isListening, setIsListening] = useState<boolean>(false);
  const [micLevel, setMicLevel] = useState<number>(0);

  const isSpeechSupported =
    typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const [micPermissionState, setMicPermissionState] = useState<MicPermissionState>(() =>
    isSpeechSupported ? 'prompt' : 'unsupported'
  );
  const [isMicModalOpen, setIsMicModalOpen] = useState(() => !isSpeechSupported);
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>(
    () => localStorage.getItem(MIC_DEVICE_STORAGE_KEY) || ''
  );

  const handleSelectMic = useCallback((deviceId: string) => {
    setSelectedMicId(deviceId);
    if (deviceId) {
      localStorage.setItem(MIC_DEVICE_STORAGE_KEY, deviceId);
    } else {
      localStorage.removeItem(MIC_DEVICE_STORAGE_KEY);
    }
  }, []);

  const handleRequestMicPermission = useCallback(async (): Promise<boolean> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicPermissionState('unsupported');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicPermissionState('granted');
      if (navigator.mediaDevices.enumerateDevices) {
        const allDevices = await navigator.mediaDevices.enumerateDevices();
        setMicDevices(allDevices.filter((d) => d.kind === 'audioinput'));
      }
      return true;
    } catch {
      setMicPermissionState('denied');
      return false;
    }
  }, []);

  const handleToggleMicDropdown = useCallback(() => {
    setIsMicModalOpen((prev) => {
      const next = !prev;
      if (next) {
        // 마이크 설정(입력 테스트)을 열 때 실시간 번역·고정단어 음성 인식 비활성화
        setIsListening(false);
        setInterimText('');
      }
      return next;
    });
  }, []);

  const handleCloseMicDropdown = useCallback(() => {
    setIsMicModalOpen(false);
  }, []);

  // 고정단어/문장 창 숨기기·펼치기 (숨길 때 입력 대상은 실시간 번역 창으로 복귀)
  const handleToggleKeywordsCollapse = useCallback(() => {
    setIsKeywordsCollapsed((prev) => {
      const next = !prev;
      if (next) {
        setActiveTarget('messages');
      }
      return next;
    });
  }, []);

  // 고정단어/문장 창 첫 클릭 시 입력 대상 전환 + 녹음 자동 시작 (마이크 테스트 중에는 비활성)
  const handleSelectKeywordsTarget = useCallback(() => {
    setActiveTarget('keywords');
    if (isMicModalOpen) {
      return;
    }
    if (micPermissionState === 'granted') {
      setIsListening(true);
    } else {
      setIsMicModalOpen(true);
    }
  }, [micPermissionState, isMicModalOpen]);

  // Handle dark mode toggle
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      document.body.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
      document.body.classList.remove('dark');
    }
  }, [isDarkMode]);

  const handleLayoutChange = (mode: LayoutMode) => {
    setLayoutMode(mode);
  };

  const handlePaneLangChange = (id: string, newLang: string) => {
    setPanes(prev => prev.map(p => p.id === id ? { ...p, targetLang: newLang } : p));

    // 첫 번째 분할창의 언어를 바꾸면 음성 인식·번역 입력 언어(sourceLang)도 함께 전환
    if (panes[0]?.id === id && newLang) {
      setSourceLang(newLang);
    }

    // 새 언어로 바꾼 창에 아직 번역되지 않은 고정 단어가 있으면 함께 번역
    const keywordsMissingLang = pinnedKeywords.filter(
      (kw) => newLang && kw.sourceLang !== newLang && !kw.translations[newLang]
    );
    if (keywordsMissingLang.length > 0) {
      (async () => {
        const { translateText } = await import('./utils/translate');
        for (const kw of keywordsMissingLang) {
          const translated = await translateText(kw.text, kw.sourceLang, newLang);
          setPinnedKeywords((prev) =>
            prev.map((item) =>
              item.id === kw.id
                ? { ...item, translations: { ...item.translations, [newLang]: translated } }
                : item
            )
          );
          await new Promise((resolve) => setTimeout(resolve, 80));
        }
      })();
    }
    
    // 최근 10개의 고유한 발화(문장) 추출
    const uniqueUtterances: { originalText: string, sourceLang: string, timestamp: number }[] = [];
    const seenTimestamps = new Set();
    
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (!seenTimestamps.has(msg.timestamp)) {
        seenTimestamps.add(msg.timestamp);
        uniqueUtterances.push({
          originalText: msg.originalText,
          sourceLang: msg.sourceLang,
          timestamp: msg.timestamp
        });
        if (uniqueUtterances.length === 10) break;
      }
    }
    
    uniqueUtterances.reverse(); // 시간순 정렬
    
    if (uniqueUtterances.length > 0) {
      const translateRecent = async () => {
        // App.tsx에서 translateText를 사용하기 위해 동적 임포트 사용 (상단 임포트 꼬임 방지)
        const { translateText } = await import('./utils/translate');
        
        for (const utterance of uniqueUtterances) {
          const translatedText = await translateText(utterance.originalText, utterance.sourceLang, newLang);
          const newMsg: Message = {
            id: crypto.randomUUID(),
            originalText: utterance.originalText,
            translatedText,
            sourceLang: utterance.sourceLang,
            targetLang: newLang,
            timestamp: utterance.timestamp
          };
          setMessages(prev => {
            // 혹시 이미 번역된 문장이 있다면 중복 추가 방지
            if (prev.some(m => m.timestamp === newMsg.timestamp && m.targetLang === newMsg.targetLang)) {
              return prev;
            }
            return [...prev, newMsg];
          });
          // 과부하 방지 딜레이
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      };
      
      translateRecent();
    }
  };

  const handleNewMessage = (msg: Message) => {
    setMessages(prev => [...prev, msg]);
  };

  const handleAddKeyword = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;

    const newKeyword: PinnedKeyword = {
      id: crypto.randomUUID(),
      text: trimmed,
      sourceLang,
      translations: {},
    };
    setPinnedKeywords((prev) => [...prev, newKeyword]);

    const targetLangs = Array.from(
      new Set(panes.slice(0, layoutMode).map((p) => p.targetLang))
    ).filter((lang) => lang && lang !== sourceLang);

    if (targetLangs.length === 0) return;

    const { translateText } = await import('./utils/translate');
    targetLangs.forEach(async (targetLang) => {
      const translated = await translateText(trimmed, sourceLang, targetLang);
      setPinnedKeywords((prev) =>
        prev.map((item) =>
          item.id === newKeyword.id
            ? { ...item, translations: { ...item.translations, [targetLang]: translated } }
            : item
        )
      );
    });
  };

  const handleRemoveKeyword = (id: string) => {
    setPinnedKeywords((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearKeywords = () => {
    setPinnedKeywords([]);
  };

  const handleClearMessages = () => {
    setMessages([]);
    setInterimText('');
  };

  const handleEditMessage = async (timestamp: number, newText: string) => {
    // 1. 임시로 원문 먼저 업데이트 (빠른 UI 반응)
    setMessages(prev => prev.map(m => 
      m.timestamp === timestamp ? { ...m, originalText: newText, translatedText: m.sourceLang === m.targetLang ? newText : m.translatedText } : m
    ));

    // 2. 백그라운드에서 다시 번역 수행
    const msgsToUpdate = messages.filter(m => m.timestamp === timestamp);
    if (msgsToUpdate.length === 0) return;
    
    const { translateText } = await import('./utils/translate');
    const sourceLang = msgsToUpdate[0].sourceLang;

    for (const msg of msgsToUpdate) {
      if (msg.targetLang !== sourceLang) {
        const translatedText = await translateText(newText, sourceLang, msg.targetLang);
        setMessages(prev => prev.map(m => m.id === msg.id ? { ...m, translatedText } : m));
        await new Promise(resolve => setTimeout(resolve, 100)); // 과부하 방지
      }
    }
  };

  return (
    <div className="flex flex-col h-screen w-full overflow-hidden bg-slate-50 dark:bg-[#090d16] transition-colors duration-200">
      <Header
        layoutMode={layoutMode}
        onLayoutChange={handleLayoutChange}
        splitDirection={splitDirection}
        onSplitDirectionChange={setSplitDirection}
        fontSize={fontSize}
        onFontSizeChange={setFontSize}
        isDarkMode={isDarkMode}
        onDarkModeToggle={() => setIsDarkMode(prev => !prev)}
        messages={messages}
        micPermissionState={micPermissionState}
        micDevices={micDevices}
        selectedMicId={selectedMicId}
        onSelectMic={handleSelectMic}
        isMicDropdownOpen={isMicModalOpen}
        onToggleMicDropdown={handleToggleMicDropdown}
        onCloseMicDropdown={handleCloseMicDropdown}
        onRequestMicPermission={handleRequestMicPermission}
        onStartListening={() => setIsListening(true)}
      />

      {/* 크롬 외 브라우저(웨일·엣지·사파리 등) 접속 시에만 표시되는 음성 인식 권장 안내 */}
      {showChromeNotice && (
        <div className="flex items-center justify-between px-6 py-2 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-sm">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              정확하고 안정적인 음성 인식을 위해 <strong>Google Chrome(크롬)</strong> 브라우저 사용을 권장합니다.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowChromeNotice(false)}
            className="p-1 rounded-md text-amber-700 hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-900/60 transition-colors shrink-0"
            aria-label="안내 닫기"
            title="닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      
      {/* 실시간 번역창 + 드래그 비율 조절 막대 + 고정단어/문장 창 (가로 배치: 하단, 세로 배치: 우측) */}
      <main
        ref={mainContainerRef}
        className={`flex-1 flex overflow-hidden p-4 ${
          splitDirection === 'horizontal' ? 'flex-row' : 'flex-col'
        } ${isDraggingSplit ? 'select-none' : ''}`}
      >
        <div
          onClick={() => setActiveTarget('messages')}
          className={`min-h-0 min-w-0 overflow-hidden rounded-2xl transition-all ${
            activeTarget === 'messages' ? 'ring-2 ring-blue-400/60' : ''
          } ${isKeywordsCollapsed ? 'flex-1' : ''}`}
          style={
            isKeywordsCollapsed
              ? undefined
              : { flexBasis: `${splitRatio}%`, flexGrow: 0, flexShrink: 0 }
          }
        >
          <TranslatorGrid 
            panes={panes.slice(0, layoutMode)} 
            layoutMode={layoutMode}
            splitDirection={splitDirection}
            fontSize={fontSize}
            messages={messages}
            onPaneLangChange={handlePaneLangChange}
            sourceLang={sourceLang}
            interimText={activeTarget === 'messages' ? interimText : ''}
            onEditMessage={handleEditMessage}
            isListening={isListening}
            micLevel={micLevel}
            isInputTargetActive={activeTarget === 'messages'}
            onSelectInputTarget={() => setActiveTarget('messages')}
            onClearMessages={handleClearMessages}
          />
        </div>

        {!isKeywordsCollapsed && (
          <>
            {/* 비율 조절 드래그 핸들 (더블클릭 시 80:20 기본값 복원) */}
            <div
              role="separator"
              aria-orientation={splitDirection === 'horizontal' ? 'vertical' : 'horizontal'}
              aria-label="언어창과 고정단어/문장 창 비율 조절"
              aria-valuenow={splitRatio}
              aria-valuemin={MIN_SPLIT_RATIO}
              aria-valuemax={MAX_SPLIT_RATIO}
              onPointerDown={(e) => {
                e.preventDefault();
                setIsDraggingSplit(true);
              }}
              onDoubleClick={() => setSplitRatio(DEFAULT_SPLIT_RATIO)}
              title={
                splitDirection === 'horizontal'
                  ? '좌우로 드래그해 비율 조절 (더블클릭: 기본값 80:20)'
                  : '위아래로 드래그해 비율 조절 (더블클릭: 기본값 80:20)'
              }
              className={`group relative flex items-center justify-center shrink-0 select-none ${
                splitDirection === 'horizontal' ? 'w-4 cursor-col-resize' : 'h-4 cursor-row-resize'
              }`}
            >
              <div
                className={`rounded-full flex items-center justify-center transition-colors ${
                  splitDirection === 'horizontal' ? 'w-1.5 h-20' : 'h-1.5 w-20'
                } ${
                  isDraggingSplit
                    ? 'bg-blue-500 text-white'
                    : 'bg-slate-300 group-hover:bg-blue-400 dark:bg-slate-600 dark:group-hover:bg-blue-500 text-slate-500'
                }`}
              >
                {splitDirection === 'horizontal' ? (
                  <GripVertical className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
                ) : (
                  <GripHorizontal className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
                )}
              </div>
              {isDraggingSplit && (
                <span
                  className={`absolute px-2 py-0.5 rounded bg-blue-600 text-white text-[11px] font-semibold shadow-sm pointer-events-none whitespace-nowrap ${
                    splitDirection === 'horizontal' ? 'top-2 left-1/2 -translate-x-1/2' : 'right-2'
                  }`}
                >
                  {splitRatio}% : {100 - splitRatio}%
                </span>
              )}
            </div>

            <div className="flex-1 min-h-0 min-w-0 overflow-hidden">
              <PinnedKeywordsBar
                keywords={pinnedKeywords}
                panes={panes.slice(0, layoutMode)}
                layoutMode={layoutMode}
                splitDirection={splitDirection}
                sourceLang={sourceLang}
                fontSize={fontSize}
                isActive={activeTarget === 'keywords'}
                isListening={isListening}
                micLevel={micLevel}
                onSelect={handleSelectKeywordsTarget}
                onRemoveKeyword={handleRemoveKeyword}
                onClearKeywords={handleClearKeywords}
                onToggleCollapse={handleToggleKeywordsCollapse}
              />
            </div>
          </>
        )}
      </main>

      {/* 고정단어/문장 숨김 상태: 하단 탭만 표시 (입력창 숨김) */}
      {isKeywordsCollapsed && (
        <div className="px-4 pb-2 bg-slate-50 dark:bg-[#090d16] shrink-0">
          <button
            type="button"
            onClick={handleToggleKeywordsCollapse}
            className="w-full flex items-center gap-2 px-4 py-2 rounded-xl border border-emerald-300 bg-emerald-100/80 hover:bg-emerald-200/75 text-emerald-900 dark:border-emerald-400/50 dark:bg-[#0f211c] dark:hover:bg-[#132c25] dark:text-emerald-200 shadow-sm transition-colors"
            aria-label="고정단어/문장 창 펼치기"
          >
            <span className="inline-flex items-center gap-1.5 text-sm font-bold">
              <Pin className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>고정단어/문장</span>
              <span className="text-xs font-medium opacity-75">({pinnedKeywords.length}개)</span>
            </span>
            <span className="ml-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-white/90 border border-emerald-300/80 text-emerald-700 dark:bg-slate-800 dark:border-emerald-500/50 dark:text-emerald-300">
              <ChevronUp className="w-3.5 h-3.5" />
              <span>펼치기</span>
            </span>
          </button>
        </div>
      )}

      <InputArea 
        sourceLang={sourceLang}
        onNewMessage={handleNewMessage}
        onInterimMessage={setInterimText}
        panes={panes.slice(0, layoutMode)}
        isListening={isListening}
        setIsListening={setIsListening}
        onMicLevelChange={setMicLevel}
        micPermissionState={micPermissionState}
        onMicPermissionStateChange={setMicPermissionState}
        micDevices={micDevices}
        onMicDevicesChange={setMicDevices}
        selectedMicId={selectedMicId}
        onSelectMic={handleSelectMic}
        isMicModalOpen={isMicModalOpen}
        setIsMicModalOpen={setIsMicModalOpen}
        activeTarget={activeTarget}
        onAddKeyword={handleAddKeyword}
      />
    </div>
  );
}

export default App;
