import { useState, useEffect, useRef, useCallback } from 'react';
import type { FormEvent } from 'react';
import { Mic, Send, Settings2 } from 'lucide-react';
import type { Message, PaneState } from '../types';
import { SUPPORTED_LANGUAGES } from '../types';
import { translateText } from '../utils/translate';
import MicSetupModal, { type MicPermissionState } from './MicSetupModal';

const MIC_DEVICE_STORAGE_KEY = 'translator_mic_device_id';

// Declare webkitSpeechRecognition for TS
declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

interface InputAreaProps {
  sourceLang: string;
  onSourceLangChange: (lang: string) => void;
  onNewMessage: (msg: Message) => void;
  onInterimMessage: (text: string) => void;
  panes: PaneState[];
  isListening: boolean;
  setIsListening: React.Dispatch<React.SetStateAction<boolean>>;
}

export default function InputArea({ 
  sourceLang, 
  onSourceLangChange, 
  onNewMessage, 
  onInterimMessage, 
  panes,
  isListening,
  setIsListening
}: InputAreaProps) {
  const [text, setText] = useState('');
  const recognitionRef = useRef<any>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);

  const isSpeechSupported =
    typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const [permissionState, setPermissionState] = useState<MicPermissionState>(() =>
    isSpeechSupported ? 'prompt' : 'unsupported'
  );
  const [isModalOpen, setIsModalOpen] = useState(() => !isSpeechSupported);
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(
    () => localStorage.getItem(MIC_DEVICE_STORAGE_KEY) || ''
  );
  
  // panes의 최신 상태를 유지하기 위한 ref (클로저 문제 해결)
  const panesRef = useRef(panes);
  useEffect(() => {
    panesRef.current = panes;
  }, [panes]);

  // isListening의 최신 상태를 유지하기 위한 ref (마이크 꺼짐 동기화 해결)
  const isListeningRef = useRef(isListening);
  useEffect(() => {
    isListeningRef.current = isListening;
  }, [isListening]);

  // selectedDeviceId의 최신 상태를 유지하기 위한 ref
  const selectedDeviceIdRef = useRef(selectedDeviceId);
  useEffect(() => {
    selectedDeviceIdRef.current = selectedDeviceId;
  }, [selectedDeviceId]);

  const stopActiveStream = useCallback(() => {
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((t) => t.stop());
      activeStreamRef.current = null;
    }
  }, []);

  // 연결된 마이크 장치 목록 조회
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      const audioInputs = allDevices.filter((d) => d.kind === 'audioinput');
      setMicDevices(audioInputs);

      // 저장된 장치가 현재 연결 목록에 없으면 기본 마이크로 복구
      const currentId = selectedDeviceIdRef.current;
      if (currentId && audioInputs.length > 0 && !audioInputs.some((d) => d.deviceId === currentId)) {
        setSelectedDeviceId('');
        localStorage.removeItem(MIC_DEVICE_STORAGE_KEY);
      }
    } catch {
      // 장치 목록 조회 실패 시 무시
    }
  }, []);

  // 선택된 마이크 변경 및 저장
  const handleSelectDevice = useCallback((deviceId: string) => {
    setSelectedDeviceId(deviceId);
    if (deviceId) {
      localStorage.setItem(MIC_DEVICE_STORAGE_KEY, deviceId);
    } else {
      localStorage.removeItem(MIC_DEVICE_STORAGE_KEY);
    }
  }, []);

  // 사용자 클릭 시 브라우저 마이크 권한 요청
  const requestMicPermission = useCallback(async (): Promise<boolean> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionState('unsupported');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setPermissionState('granted');
      await refreshDevices();
      return true;
    } catch {
      setPermissionState('denied');
      return false;
    }
  }, [refreshDevices]);

  // 선택한 마이크 트랙을 사용해 음성인식 시작 (미지원 브라우저는 기본 start로 폴백)
  const startRecognitionWithMic = useCallback(async () => {
    const recognition = recognitionRef.current;
    if (!recognition) return;

    stopActiveStream();

    let audioTrack: MediaStreamTrack | undefined;
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const constraints: MediaStreamConstraints = {
          audio: selectedDeviceIdRef.current
            ? { deviceId: { exact: selectedDeviceIdRef.current } }
            : true,
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        activeStreamRef.current = stream;
        audioTrack = stream.getAudioTracks()[0];
      } catch (err: any) {
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          setPermissionState('denied');
          setIsListening(false);
          setIsModalOpen(true);
          return;
        }
        // 특정 장치 연결 실패 시 기본 마이크로 폴백
        if (selectedDeviceIdRef.current) {
          handleSelectDevice('');
        }
      }
    }

    try {
      if (audioTrack) {
        try {
          recognition.start(audioTrack);
        } catch (err: any) {
          if (err?.name === 'InvalidStateError') return;
          // start(MediaStreamTrack) 미지원 브라우저 폴백
          recognition.start();
        }
      } else {
        recognition.start();
      }
    } catch (e: any) {
      if (e?.name !== 'InvalidStateError') {
        setIsListening(false);
        stopActiveStream();
      }
    }
  }, [handleSelectDevice, setIsListening, stopActiveStream]);

  // 초기 진입 시 마이크 권한 확인: 미허용이면 브라우저 팝업 대신 자체 UI 모달 표시
  useEffect(() => {
    if (!isSpeechSupported) {
      return;
    }

    let permissionStatus: PermissionStatus | null = null;
    let mounted = true;

    const checkInitialPermission = async () => {
      if (navigator.permissions?.query) {
        try {
          permissionStatus = await navigator.permissions.query({ name: 'microphone' as PermissionName });
          if (!mounted) return;

          const state = permissionStatus.state as MicPermissionState;
          setPermissionState(state);

          if (state === 'granted') {
            await refreshDevices();
            setIsListening(true);
          } else {
            // 페이지 진입 직후 브라우저 기본 팝업이 뜨지 않도록 자체 모달만 표시
            setIsModalOpen(true);
          }

          permissionStatus.onchange = () => {
            if (!mounted || !permissionStatus) return;
            const nextState = permissionStatus.state as MicPermissionState;
            setPermissionState(nextState);
            if (nextState === 'granted') {
              refreshDevices();
            } else {
              setIsListening(false);
              stopActiveStream();
            }
          };
          return;
        } catch {
          // permissions.query 미지원 환경 폴백
        }
      }

      if (mounted) {
        setPermissionState('prompt');
        setIsModalOpen(true);
      }
    };

    checkInitialPermission();

    const handleDeviceChange = () => {
      refreshDevices();
    };
    navigator.mediaDevices?.addEventListener('devicechange', handleDeviceChange);

    return () => {
      mounted = false;
      if (permissionStatus) {
        permissionStatus.onchange = null;
      }
      navigator.mediaDevices?.removeEventListener('devicechange', handleDeviceChange);
    };
  }, [refreshDevices, setIsListening, stopActiveStream]);

  // Initialize Speech Recognition
  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true; // Show results while speaking
      const currentLang = SUPPORTED_LANGUAGES.find(l => l.code === sourceLang);
      recognition.lang = currentLang ? currentLang.locale : sourceLang;

      recognition.onresult = async (event: any) => {
        let finalTranscript = '';
        let interimTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            finalTranscript += event.results[i][0].transcript;
          } else {
            interimTranscript += event.results[i][0].transcript;
          }
        }

        // 상단 분할창으로 보여주기용 임시 텍스트 전달
        if (interimTranscript) {
          onInterimMessage(interimTranscript);
        }

        // 최종 문장이 완성되었을 때
        if (finalTranscript) {
          onInterimMessage(''); // 임시 텍스트 지우기
          await processAndTranslate(finalTranscript);
        }
      };

      recognition.onerror = (event: any) => {
        console.error('Speech recognition error', event.error);
        if (event.error === 'not-allowed') {
          setIsListening(false);
          stopActiveStream();
          setPermissionState('denied');
          setIsModalOpen(true);
        } else if (event.error !== 'no-speech') {
          // 크롬에서 에러로 인해 마이크가 중단된 경우 UI 상태 동기화
          setIsListening(false);
          stopActiveStream();
        }
      };

      recognition.onend = () => {
        // Automatically restart if it was supposed to be listening
        if (isListeningRef.current) {
          if (document.hidden) {
            // 브라우저 탭이 숨겨지면 크롬이 마이크를 강제로 끕니다. UI 상태를 꺼짐으로 동기화합니다.
            setIsListening(false);
            stopActiveStream();
          } else {
            // 크롬 버그 우회: onend 직후 바로 start()를 호출하면 무시되거나 에러가 날 수 있으므로 약간의 지연 추가
            setTimeout(() => {
              if (isListeningRef.current && !document.hidden) {
                startRecognitionWithMic();
              }
            }, 100);
          }
        }
      };

      recognitionRef.current = recognition;
    }

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopActiveStream();
    };
  }, [sourceLang, startRecognitionWithMic, stopActiveStream]); // Re-init when source language changes

  // 브라우저 탭 활성/비활성 상태 감지하여 마이크 상태 동기화
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && isListening) {
        setIsListening(false);
        stopActiveStream();
        if (recognitionRef.current) {
          try { recognitionRef.current.stop(); } catch { /* ignore */ }
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [isListening, setIsListening, stopActiveStream]);

  // Keep recognition state synced (선택된 마이크 변경 시에도 재시작)
  useEffect(() => {
    if (!recognitionRef.current) return;

    if (isListening) {
      startRecognitionWithMic();
    } else {
      try { recognitionRef.current.stop(); } catch { /* ignore */ }
      stopActiveStream();
    }
  }, [isListening, selectedDeviceId, startRecognitionWithMic, stopActiveStream]);

  // Listen for custom toggle event and spacebar
  useEffect(() => {
    const attemptToggle = () => {
      if (permissionState !== 'granted') {
        setIsModalOpen(true);
        return;
      }
      setIsListening(prev => !prev);
    };
    
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        const target = e.target as HTMLElement;
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA' && target.tagName !== 'SELECT') {
          e.preventDefault();
          attemptToggle();
        }
      }
    };

    window.addEventListener('toggleMic', attemptToggle);
    window.addEventListener('keydown', handleKeyDown);
    
    return () => {
      window.removeEventListener('toggleMic', attemptToggle);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [permissionState, setIsListening]);

  const toggleListening = () => {
    if (permissionState !== 'granted') {
      setIsModalOpen(true);
      return;
    }
    setIsListening(!isListening);
  };

  const processAndTranslate = async (rawInputText: string) => {
    if (!rawInputText.trim()) return;

    let inputText = rawInputText.trim();

    // 한국어 음성 기호 입력 스마트 변환 기능
    if (sourceLang === 'ko') {
      inputText = inputText.replace(/\s*물음표$/, '?');
      inputText = inputText.replace(/\s*느낌표$/, '!');
      inputText = inputText.replace(/\s*마침표$/, '.');
      inputText = inputText.replace(/\s*쉼표$/, ',');
    }

    // Get unique target languages to avoid duplicate API calls
    const targetLangs = Array.from(new Set(panesRef.current.map(p => p.targetLang))).filter(Boolean);
    const timestamp = Date.now();
    
    // 1. 입력 언어(sourceLang)는 번역이 필요 없으므로 0초 만에 가장 먼저 즉시 렌더링
    if (targetLangs.includes(sourceLang)) {
      onNewMessage({
        id: crypto.randomUUID(),
        originalText: inputText,
        translatedText: inputText, // 원문 그대로
        sourceLang,
        targetLang: sourceLang,
        timestamp
      });
    }

    // 2. 나머지 외국어 창들은 순차 대기 없이 '완전 병렬'로 동시에 번역 요청 (속도 4배 향상)
    const foreignLangs = targetLangs.filter(lang => lang !== sourceLang);
    
    foreignLangs.forEach(async (targetLang) => {
      const translatedText = await translateText(inputText, sourceLang, targetLang);
      
      onNewMessage({
        id: crypto.randomUUID(),
        originalText: inputText,
        translatedText,
        sourceLang,
        targetLang,
        timestamp
      });
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    
    const inputText = text;
    setText(''); // Clear input immediately for better UX
    await processAndTranslate(inputText);
  };

  return (
    <>
      <div className="bg-white dark:bg-slate-800 p-4 border-t border-slate-200 dark:border-slate-700 z-10 shadow-[0_-4px_6px_-1px_rgb(0,0,0,0.05)] flex items-center justify-between w-full gap-4">
        <form onSubmit={handleSubmit} className="flex items-center space-x-3 flex-1 min-w-0 pr-4">
          
          {/* Source Language Selector */}
          <select
            value={sourceLang}
            onChange={(e) => onSourceLangChange(e.target.value)}
            className="bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-200 px-3 py-3 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 min-w-[120px] font-medium shrink-0"
          >
            {SUPPORTED_LANGUAGES.map(lang => (
              <option key={lang.code} value={lang.code}>{lang.name}</option>
            ))}
          </select>

          {/* Text Input */}
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="번역할 텍스트를 입력하거나 마이크로 말씀하세요..."
            className="flex-1 min-w-0 bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-200 px-4 py-3 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 placeholder-slate-400 dark:placeholder-slate-500"
          />

          {/* Submit Button */}
          <button
            type="submit"
            disabled={!text.trim()}
            className="p-4 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white rounded-full transition-colors flex items-center justify-center shrink-0"
          >
            <Send className="w-5 h-5" />
          </button>

          {/* 마이크 장치 선택 및 설정 */}
          <div className="flex items-center space-x-1.5 shrink-0">
            {permissionState === 'granted' && (
              <select
                value={selectedDeviceId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (isListening && recognitionRef.current) {
                    try { recognitionRef.current.stop(); } catch { /* ignore */ }
                  }
                  handleSelectDevice(nextId);
                }}
                className="bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm px-2.5 py-2.5 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 max-w-[170px] truncate"
                title="음성 인식 마이크 선택"
                aria-label="음성 인식 마이크 선택"
              >
                <option value="">기본 마이크</option>
                {micDevices.map((device, index) => (
                  <option key={device.deviceId || index} value={device.deviceId}>
                    {device.label || `마이크 ${index + 1}`}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="p-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300 transition-colors shrink-0"
              title="마이크 권한 및 장치 테스트"
              aria-label="마이크 권한 및 장치 테스트"
            >
              <Settings2 className="w-5 h-5" />
            </button>
          </div>

          {/* Google Style Mic Toggle Button */}
          <button
            type="button"
            onClick={toggleListening}
            className={`relative w-14 h-14 rounded-full flex items-center justify-center transition-all duration-300 shadow-md shrink-0 ${
              isListening 
                ? 'bg-[#00a1f1] scale-110 shadow-[0_0_20px_rgba(0,161,241,0.6)]' 
                : 'bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600'
            }`}
            title={isListening ? "마이크 끄기" : "마이크 켜기"}
          >
            {isListening ? (
              <div className="flex items-center justify-center space-x-[4px] relative z-10">
                <div className="w-[4px] h-[16px] bg-slate-900 rounded-full animate-eq1"></div>
                <div className="w-[4px] h-[22px] bg-slate-900 rounded-full animate-eq2"></div>
                <div className="w-[4px] h-[16px] bg-slate-900 rounded-full animate-eq3"></div>
              </div>
            ) : (
              <Mic className="w-6 h-6 text-[#4bc0e8]" strokeWidth={2} />
            )}
          </button>
        </form>

        {/* 우측 하단 두뇌발전소 개선 요청 피드백 섹션 */}
        <a 
          href="https://open.kakao.com/o/sOXYSmN" 
          target="_blank" 
          rel="noopener noreferrer"
          className="flex items-center space-x-4 shrink-0 hover:opacity-80 transition-all cursor-pointer group border-l border-slate-200 dark:border-slate-700 pl-6"
          title="두뇌발전소에 사이트 개선 요청하기"
        >
          <span className="text-sm text-slate-400 dark:text-slate-500 font-bold tracking-tight group-hover:text-blue-500 whitespace-nowrap flex items-center transition-colors">
            <span className="text-xl opacity-60 mr-1.5">💡</span> 
            기능 개선 요청하기 
            <span className="text-2xl ml-1.5 opacity-60 group-hover:translate-x-1 transition-all group-hover:opacity-100">👉</span>
          </span>
          <img 
            src="/logo.png" 
            alt="두뇌발전소" 
            className="h-12 object-contain rounded shadow-sm group-hover:shadow-md transition-shadow" 
          />
        </a>
      </div>

      <MicSetupModal
        isOpen={isModalOpen}
        permissionState={permissionState}
        devices={micDevices}
        selectedDeviceId={selectedDeviceId}
        onSelectDevice={(nextId) => {
          if (isListening && recognitionRef.current) {
            try { recognitionRef.current.stop(); } catch { /* ignore */ }
          }
          handleSelectDevice(nextId);
        }}
        onRequestPermission={requestMicPermission}
        onStartListening={() => setIsListening(true)}
        onClose={() => setIsModalOpen(false)}
      />
    </>
  );
}
