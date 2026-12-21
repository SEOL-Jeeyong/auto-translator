import { useState, useEffect, useCallback } from 'react';
import { AlertCircle, X } from 'lucide-react';
import Header from './components/Header';
import TranslatorGrid from './components/TranslatorGrid';
import InputArea from './components/InputArea';
import type { MicPermissionState } from './components/MicSetupModal';
import type { PaneState, LayoutMode, Message, SplitDirection } from './types';

const MIC_DEVICE_STORAGE_KEY = 'translator_mic_device_id';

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
        return JSON.parse(saved);
      } catch (e) {
        // parsing error fallback
      }
    }
    return [
      { id: '1', targetLang: 'ko' },
      { id: '2', targetLang: 'mn' },
      { id: '3', targetLang: 'my' },
      { id: '4', targetLang: '' },
    ];
  });

  // 언어 설정이 바뀔 때마다 브라우저에 저장
  useEffect(() => {
    localStorage.setItem('translator_panes', JSON.stringify(panes));
  }, [panes]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [sourceLang, setSourceLang] = useState<string>('ko');
  const [interimText, setInterimText] = useState<string>('');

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
    <div className="flex flex-col h-screen w-full overflow-hidden bg-slate-50 dark:bg-slate-900 transition-colors duration-200">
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
        onOpenMicModal={() => setIsMicModalOpen(true)}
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
      
      <main className="flex-1 overflow-hidden p-4">
        <TranslatorGrid 
          panes={panes.slice(0, layoutMode)} 
          layoutMode={layoutMode}
          splitDirection={splitDirection}
          fontSize={fontSize}
          messages={messages}
          onPaneLangChange={handlePaneLangChange}
          sourceLang={sourceLang}
          interimText={interimText}
          onEditMessage={handleEditMessage}
          isListening={isListening}
          micLevel={micLevel}
        />
      </main>

      <InputArea 
        sourceLang={sourceLang}
        onSourceLangChange={setSourceLang}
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
      />
    </div>
  );
}

export default App;
