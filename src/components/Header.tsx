import { useEffect, useRef } from 'react';
import type { LayoutMode, Message, SplitDirection } from '../types';
import MicSetupModal, { type MicPermissionState } from './MicSetupModal';
import { Moon, Sun, Type, Columns, Rows, Download, Maximize, Mic, SlidersHorizontal } from 'lucide-react';

interface HeaderProps {
  layoutMode: LayoutMode;
  onLayoutChange: (mode: LayoutMode) => void;
  splitDirection: SplitDirection;
  onSplitDirectionChange: (direction: SplitDirection) => void;
  fontSize: number;
  onFontSizeChange: (size: number) => void;
  isDarkMode: boolean;
  onDarkModeToggle: () => void;
  messages: Message[];
  micPermissionState: MicPermissionState;
  micDevices: MediaDeviceInfo[];
  selectedMicId: string;
  onSelectMic: (deviceId: string) => void;
  isMicDropdownOpen: boolean;
  onToggleMicDropdown: () => void;
  onCloseMicDropdown: () => void;
  onRequestMicPermission: () => Promise<boolean>;
  onStartListening: () => void;
}

export default function Header({
  layoutMode,
  onLayoutChange,
  splitDirection,
  onSplitDirectionChange,
  fontSize,
  onFontSizeChange,
  isDarkMode,
  onDarkModeToggle,
  messages,
  micPermissionState,
  micDevices,
  selectedMicId,
  onSelectMic,
  isMicDropdownOpen,
  onToggleMicDropdown,
  onCloseMicDropdown,
  onRequestMicPermission,
  onStartListening,
}: HeaderProps) {
  const micDropdownRef = useRef<HTMLDivElement>(null);

  // 드롭다운 외부 클릭 또는 ESC 키 입력 시 닫기
  useEffect(() => {
    if (!isMicDropdownOpen) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (micDropdownRef.current && !micDropdownRef.current.contains(e.target as Node)) {
        onCloseMicDropdown();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseMicDropdown();
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMicDropdownOpen, onCloseMicDropdown]);
  
  const handleExport = () => {
    // Generate text content
    const textContent = messages.map(m => `[${new Date(m.timestamp).toLocaleTimeString()}] ${m.originalText} -> ${m.translatedText} (${m.targetLang})`).join('\n');
    const blob = new Blob([textContent], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `대화기록_${new Date().toISOString().slice(0,10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen();
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      }
    }
  };

  return (
    <header className="flex items-center justify-between px-6 py-3 bg-white dark:bg-slate-800 shadow-sm border-b border-slate-200 dark:border-slate-700 z-30 relative">
      <div className="flex items-center space-x-4">
        <h1 className="mr-4 inline-flex items-center gap-2.5 whitespace-nowrap rounded-xl bg-gradient-to-br from-slate-900 to-slate-800 py-1.5 pl-2 pr-3.5 shadow-[0_3px_10px_rgba(15,23,42,0.18)]">
          {/* 실시간 음파 마이크 로고 */}
          <svg
            width="28"
            height="28"
            viewBox="0 0 36 36"
            fill="none"
            className="shrink-0"
            aria-hidden="true"
          >
            <rect x="2" y="2" width="32" height="32" rx="16" fill="#EFF6FF" stroke="#93C5FD" strokeWidth="1.5" />
            <rect x="14.5" y="8" width="7" height="12" rx="3.5" fill="#2563EB" />
            <path d="M11 17.5a7 7 0 0014 0M18 24.5V28" stroke="#1D4ED8" strokeWidth="2" strokeLinecap="round" />
            <path d="M7.5 14v5M28.5 14v5" stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          <span className="bg-gradient-to-r from-sky-300 via-white to-emerald-300 bg-clip-text text-lg font-black leading-none tracking-tight text-transparent">
            글로벌 번역기
          </span>
        </h1>
        
        {/* Split Direction Control (음각 트랙 + 양각 반전 슬라이딩 선택 버튼) */}
        <div className="relative inline-grid grid-cols-2 items-center bg-slate-200/75 dark:bg-slate-800/90 rounded-lg p-1 border border-slate-300/60 dark:border-slate-950/60 shadow-[inset_0_2px_4px_rgba(15,23,42,0.14),inset_0_1px_1px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.5)]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-0.5rem)/2)] rounded-md bg-blue-600 dark:bg-blue-500 border border-blue-700/80 dark:border-blue-400/60 shadow-[0_2px_6px_rgba(37,99,235,0.35),0_1px_2px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.35)] transition-transform duration-200 ease-out motion-reduce:transition-none"
            style={{ transform: `translateX(${splitDirection === 'vertical' ? 0 : 100}%)` }}
          />
          <button
            onClick={() => onSplitDirectionChange('vertical')}
            className={`relative z-10 flex items-center justify-center px-2.5 py-1 text-sm font-medium rounded-md whitespace-nowrap transition-colors ${
              splitDirection === 'vertical'
                ? 'text-white font-semibold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
            title="가로 배치 (좌우 나란히)"
          >
            <Columns className="w-4 h-4 mr-1 shrink-0" />
            가로배치
          </button>
          <button
            onClick={() => onSplitDirectionChange('horizontal')}
            className={`relative z-10 flex items-center justify-center px-2.5 py-1 text-sm font-medium rounded-md whitespace-nowrap transition-colors ${
              splitDirection === 'horizontal'
                ? 'text-white font-semibold'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
            title="세로 배치 (위아래 쌓기)"
          >
            <Rows className="w-4 h-4 mr-1 shrink-0" />
            세로배치
          </button>
        </div>

        {/* Layout Controls (음각 트랙 + 양각 반전 슬라이딩 선택 버튼) */}
        <div className="relative inline-grid grid-cols-4 items-center bg-slate-200/75 dark:bg-slate-800/90 rounded-lg p-1 border border-slate-300/60 dark:border-slate-950/60 shadow-[inset_0_2px_4px_rgba(15,23,42,0.14),inset_0_1px_1px_rgba(15,23,42,0.08)] dark:shadow-[inset_0_2px_5px_rgba(0,0,0,0.5)]">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-0.5rem)/4)] rounded-md bg-blue-600 dark:bg-blue-500 border border-blue-700/80 dark:border-blue-400/60 shadow-[0_2px_6px_rgba(37,99,235,0.35),0_1px_2px_rgba(15,23,42,0.18),inset_0_1px_0_rgba(255,255,255,0.35)] transition-transform duration-200 ease-out motion-reduce:transition-none"
            style={{ transform: `translateX(${(layoutMode - 2) * 100}%)` }}
          />
          {[2, 3, 4, 5].map((mode) => (
            <button
              key={mode}
              onClick={() => onLayoutChange(mode as LayoutMode)}
              className={`relative z-10 px-3 py-1 text-sm font-medium rounded-md whitespace-nowrap text-center transition-colors ${
                layoutMode === mode
                  ? 'text-white font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {mode}분할
            </button>
          ))}
        </div>

        {/* 마이크 현재 선택 표시 및 설정 (상단 헤더 배치 · 중복 드롭다운 제거) */}
        <div ref={micDropdownRef} className="relative flex items-center bg-slate-100 dark:bg-slate-700 rounded-lg p-1 space-x-1.5">
          {micPermissionState === 'granted' && (
            <div
              className="flex items-center space-x-1.5 pl-2 pr-1 py-1 text-slate-700 dark:text-slate-200 text-sm font-medium max-w-[200px]"
              title={
                micDevices.find((d) => d.deviceId === selectedMicId)?.label || '기본 마이크'
              }
            >
              <Mic className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span className="truncate">
                {micDevices.find((d) => d.deviceId === selectedMicId)?.label || '기본 마이크'}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleMicDropdown}
            aria-expanded={isMicDropdownOpen}
            aria-haspopup="menu"
            className={`flex items-center space-x-1.5 px-2.5 py-1 text-sm font-medium rounded-md shadow-sm transition-colors shrink-0 ${
              isMicDropdownOpen
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-slate-600 text-slate-700 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400'
            }`}
            title="마이크 권한 및 입력 테스트"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>마이크 설정</span>
          </button>

          <MicSetupModal
            variant="dropdown"
            isOpen={isMicDropdownOpen}
            permissionState={micPermissionState}
            devices={micDevices}
            selectedDeviceId={selectedMicId}
            onSelectDevice={onSelectMic}
            onRequestPermission={onRequestMicPermission}
            onStartListening={onStartListening}
            onClose={onCloseMicDropdown}
          />
        </div>
      </div>

      <div className="flex items-center space-x-4">
        {/* Font Size Control */}
        <div className="flex items-center space-x-2 bg-slate-100 dark:bg-slate-700 rounded-lg p-1 px-3">
          <Type className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          <input 
            type="range" 
            min="12" 
            max="48" 
            value={fontSize} 
            onChange={(e) => onFontSizeChange(Number(e.target.value))}
            className="w-24 h-2 bg-slate-300 rounded-lg appearance-none cursor-pointer dark:bg-slate-600"
          />
          <span className="text-sm font-medium w-6 text-center">{fontSize}</span>
        </div>

        {/* Tools */}
        <button 
          onClick={handleExport}
          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors"
          title="대화 기록 저장"
        >
          <Download className="w-5 h-5" />
        </button>

        <button 
          onClick={handleFullscreen}
          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors"
          title="전체 화면"
        >
          <Maximize className="w-5 h-5" />
        </button>

        <button 
          onClick={onDarkModeToggle}
          className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors"
          title={isDarkMode ? "라이트 모드로 전환" : "다크 모드로 전환"}
        >
          {isDarkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
        </button>
      </div>
    </header>
  );
}
