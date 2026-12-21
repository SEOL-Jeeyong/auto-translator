import { useState, useEffect, useRef, useCallback } from 'react';
import type { FormEvent } from 'react';
import { Mic, Send, AlertTriangle, RotateCcw } from 'lucide-react';
import type { Message, PaneState } from '../types';
import { SUPPORTED_LANGUAGES } from '../types';
import { translateText } from '../utils/translate';
import type { MicPermissionState } from './MicSetupModal';

// Declare webkitSpeechRecognition for TS
declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

interface InputAreaProps {
  sourceLang: string;
  onNewMessage: (msg: Message) => void;
  onInterimMessage: (text: string) => void;
  panes: PaneState[];
  isListening: boolean;
  setIsListening: React.Dispatch<React.SetStateAction<boolean>>;
  onMicLevelChange?: (level: number) => void;
  micPermissionState: MicPermissionState;
  onMicPermissionStateChange: (state: MicPermissionState) => void;
  micDevices: MediaDeviceInfo[];
  onMicDevicesChange: (devices: MediaDeviceInfo[]) => void;
  selectedMicId: string;
  onSelectMic: (deviceId: string) => void;
  isMicModalOpen: boolean;
  setIsMicModalOpen: (open: boolean) => void;
  activeTarget: 'messages' | 'keywords';
  onAddKeyword: (text: string) => void;
}

export default function InputArea({ 
  sourceLang, 
  onNewMessage, 
  onInterimMessage, 
  panes,
  isListening,
  setIsListening,
  onMicLevelChange,
  micPermissionState: permissionState,
  onMicPermissionStateChange: setPermissionState,
  micDevices,
  onMicDevicesChange: setMicDevices,
  selectedMicId: selectedDeviceId,
  onSelectMic: handleSelectDevice,
  isMicModalOpen,
  setIsMicModalOpen: setIsModalOpen,
  activeTarget,
  onAddKeyword,
}: InputAreaProps) {
  const [text, setText] = useState('');
  const [isInputFlashing, setIsInputFlashing] = useState(false);
  const textInputRef = useRef<HTMLInputElement>(null);
  const flashTimerRef = useRef<number | null>(null);
  const wasListeningBeforeTtsRef = useRef(false);
  const isTtsSpeakingRef = useRef(false);
  const [micLevel, setMicLevel] = useState(0);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [isDefaultMicFallback, setIsDefaultMicFallback] = useState(false);
  const [originalWinMicName, setOriginalWinMicName] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const isStartingRef = useRef(false);
  const isRecognizingRef = useRef(false);
  const consecutiveErrorsRef = useRef(0);
  const lastResultTimeRef = useRef<number>(0);
  const restartTimerRef = useRef<number | null>(null);
  const winSyncDoneForDeviceRef = useRef<string | null>(null);
  const originalWinMicNameRef = useRef<string | null>(null);
  const micDevicesRef = useRef<MediaDeviceInfo[]>(micDevices);
  const lastInterimRef = useRef('');
  const interimFinalizeTimerRef = useRef<number | null>(null);
  const lastCommittedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const lastVoiceTimeRef = useRef<number>(0);
  const sourceLangRef = useRef(sourceLang);
  const processAndTranslateRef = useRef<(rawInputText: string) => Promise<void>>(async () => {});
  const createRecognitionRef = useRef<() => any>(() => null);

  useEffect(() => {
    sourceLangRef.current = sourceLang;
  }, [sourceLang]);

  useEffect(() => {
    originalWinMicNameRef.current = originalWinMicName;
  }, [originalWinMicName]);

  useEffect(() => {
    micDevicesRef.current = micDevices;
  }, [micDevices]);

  const isSpeechSupported =
    typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  
  // 콜백/상태 setter를 ref로 보관해 useEffect 불필요한 재실행(루프) 방지
  const panesRef = useRef(panes);
  useEffect(() => {
    panesRef.current = panes;
  }, [panes]);

  const isListeningRef = useRef(isListening);
  useEffect(() => {
    isListeningRef.current = isListening;
  }, [isListening]);

  const selectedDeviceIdRef = useRef(selectedDeviceId);
  useEffect(() => {
    selectedDeviceIdRef.current = selectedDeviceId;
  }, [selectedDeviceId]);

  const onMicLevelChangeRef = useRef(onMicLevelChange);
  useEffect(() => {
    onMicLevelChangeRef.current = onMicLevelChange;
  }, [onMicLevelChange]);

  const onInterimMessageRef = useRef(onInterimMessage);
  useEffect(() => {
    onInterimMessageRef.current = onInterimMessage;
  }, [onInterimMessage]);

  const handleSelectDeviceRef = useRef(handleSelectDevice);
  useEffect(() => {
    handleSelectDeviceRef.current = handleSelectDevice;
  }, [handleSelectDevice]);

  const setPermissionStateRef = useRef(setPermissionState);
  useEffect(() => {
    setPermissionStateRef.current = setPermissionState;
  }, [setPermissionState]);

  const setMicDevicesRef = useRef(setMicDevices);
  useEffect(() => {
    setMicDevicesRef.current = setMicDevices;
  }, [setMicDevices]);

  const setIsModalOpenRef = useRef(setIsModalOpen);
  useEffect(() => {
    setIsModalOpenRef.current = setIsModalOpen;
  }, [setIsModalOpen]);

  const stopActiveStream = useCallback(() => {
    if (interimFinalizeTimerRef.current !== null) {
      clearTimeout(interimFinalizeTimerRef.current);
      interimFinalizeTimerRef.current = null;
    }
    if (restartTimerRef.current !== null) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((t) => t.stop());
      activeStreamRef.current = null;
    }
    setMicLevel(0);
    onMicLevelChangeRef.current?.(0);
  }, []);

  // 활성 마이크 스트림에서 실시간 음량(0-100) 측정
  const startAudioLevelMeter = useCallback((stream: MediaStream) => {
    try {
      const AudioContextClass =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioContextClass();
      audioCtxRef.current = audioCtx;

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const dataArray = new Uint8Array(analyser.fftSize);
      let lastReported = -1;

      const updateLevel = () => {
        if (!activeStreamRef.current) return;
        analyser.getByteTimeDomainData(dataArray);
        let sumSq = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const normalized = (dataArray[i] - 128) / 128;
          sumSq += normalized * normalized;
        }
        const rms = Math.sqrt(sumSq / dataArray.length);
        // 작은 말소리도 뚜렷하게 보이도록 RMS 기반 비선형 스케일링 적용
        const level = rms < 0.008 ? 0 : Math.min(100, Math.round(Math.pow(rms * 5.5, 0.75) * 100));
        if (level >= 6) {
          lastVoiceTimeRef.current = Date.now();
        }
        if (Math.abs(level - lastReported) >= 2 || (level === 0 && lastReported !== 0)) {
          lastReported = level;
          setMicLevel(level);
          onMicLevelChangeRef.current?.(level);
        }
        animFrameRef.current = requestAnimationFrame(updateLevel);
      };
      updateLevel();
    } catch {
      // AudioContext 생성 실패 시 레벨 측정만 생략
    }
  }, []);

  // 연결된 마이크 장치 목록 조회
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      const audioInputs = allDevices.filter((d) => d.kind === 'audioinput');
      setMicDevicesRef.current(audioInputs);

      // 저장된 장치가 현재 연결 목록에 없으면 기본 마이크로 복구
      const currentId = selectedDeviceIdRef.current;
      if (currentId && audioInputs.length > 0 && !audioInputs.some((d) => d.deviceId === currentId)) {
        handleSelectDeviceRef.current('');
      }
    } catch {
      // 장치 목록 조회 실패 시 무시
    }
  }, []);

  // 로컬 Windows 서버에 선택한 마이크를 OS 기본 녹음 장치로 동기화 요청 (비-Windows/외부 배포 시 자동 폴백)
  const syncWindowsDefaultMic = useCallback(async (deviceId: string): Promise<{ synced: boolean; switched: boolean }> => {
    try {
      if (!deviceId) {
        if (originalWinMicNameRef.current) {
          await fetch('/api/mic/restore-default', { method: 'POST' });
          setOriginalWinMicName(null);
          return { synced: true, switched: true };
        }
        return { synced: true, switched: false };
      }

      const device = micDevicesRef.current.find((d) => d.deviceId === deviceId);
      if (!device?.label) {
        return { synced: false, switched: false };
      }

      const res = await fetch('/api/mic/set-default', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: device.label }),
      });
      if (!res.ok) return { synced: false, switched: false };

      const data = await res.json();
      if (data?.ok) {
        setOriginalWinMicName(data.originalDefaultMic?.name || null);
        return { synced: true, switched: Boolean(data.switched) };
      }
      return { synced: false, switched: false };
    } catch {
      return { synced: false, switched: false };
    }
  }, []);

  // 원래 Windows 기본 마이크로 즉시 수동 복원
  const handleRestoreWindowsMic = useCallback(async () => {
    try {
      await fetch('/api/mic/restore-default', { method: 'POST' });
    } catch {
      // ignore
    }
    setOriginalWinMicName(null);
    handleSelectDeviceRef.current('');
  }, []);

  // 탭 닫기·새로고침 시 원래 Windows 기본 마이크 자동 복원
  useEffect(() => {
    const handleUnload = () => {
      if (originalWinMicNameRef.current && navigator.sendBeacon) {
        navigator.sendBeacon('/api/mic/restore-default');
      }
    };
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, []);

  // onend 직후 가벼운 재시작: 기존 마이크 스트림·AudioContext·Windows 기본 장치를 유지하되,
  // 네이버 웨일 ns_recog 재사용 시 좀비 상태 방지를 위해 새 SpeechRecognition 인스턴스로 깔끔히 재연결
  const restartRecognitionOnly = useCallback(() => {
    if (!isListeningRef.current || document.hidden || isStartingRef.current) return;

    const recognition = createRecognitionRef.current();
    if (!recognition) return;

    const isWhale = /Whale/i.test(navigator.userAgent);
    const audioTrack = activeStreamRef.current?.getAudioTracks()[0];
    const isWinSynced = winSyncDoneForDeviceRef.current === selectedDeviceIdRef.current;

    try {
      if (!isWhale && !isWinSynced && audioTrack && selectedDeviceIdRef.current) {
        try {
          recognition.start(audioTrack);
        } catch (err: any) {
          if (err?.name === 'InvalidStateError') return;
          recognition.start();
        }
      } else {
        recognition.start();
      }
    } catch (e: any) {
      isRecognizingRef.current = false;
      if (e?.name !== 'InvalidStateError') {
        // 일시적 시작 실패는 워치독이 1.5초 뒤 자동 복구하도록 둠
        console.warn('Speech recognition restart warning:', e);
      }
    }
  }, []);

  // 선택한 마이크 트랙을 사용해 음성인식 시작 (초기 시작·마이크 변경 시에만 Windows 동기화 및 스트림 생성)
  const startRecognitionWithMic = useCallback(async () => {
    const recognition = recognitionRef.current;
    if (!recognition || isStartingRef.current || !isListeningRef.current) return;

    isStartingRef.current = true;
    stopActiveStream();

    let audioTrack: MediaStreamTrack | undefined;
    try {
      // 1. 로컬 Windows 환경이면 OS 기본 녹음 장치를 선택한 마이크로 먼저 동기화
      const winSync = await syncWindowsDefaultMic(selectedDeviceIdRef.current);
      if (!isListeningRef.current) return;

      winSyncDoneForDeviceRef.current = winSync.synced ? selectedDeviceIdRef.current : null;

      // Windows 기본 장치 전환 직후 오디오 서브시스템 안정화 대기 (웨일 ns_recog 크래시 방지)
      if (winSync.switched) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        if (!isListeningRef.current) return;
      }

      if (navigator.mediaDevices?.getUserMedia) {
        try {
          const constraints: MediaStreamConstraints = {
            audio: selectedDeviceIdRef.current
              ? { deviceId: { exact: selectedDeviceIdRef.current } }
              : true,
          };
          const stream = await navigator.mediaDevices.getUserMedia(constraints);
          if (!isListeningRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          activeStreamRef.current = stream;
          audioTrack = stream.getAudioTracks()[0];
          startAudioLevelMeter(stream);
        } catch (err: any) {
          if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
            setPermissionStateRef.current('denied');
            setIsListening(false);
            setIsModalOpenRef.current(true);
            return;
          }
          // 특정 장치 연결 실패 시 기본 마이크로 폴백
          if (selectedDeviceIdRef.current) {
            handleSelectDeviceRef.current('');
          }
        }
      }

      if (!isListeningRef.current) return;

      // 네이버 웨일 자체 엔진(ns_recog)은 start(MediaStreamTrack) 인자를 전달하면 크래시가 날 수 있으므로 0인자로 호출
      const isWhale = /Whale/i.test(navigator.userAgent);
      try {
        if (!isWhale && !winSync.synced && audioTrack && selectedDeviceIdRef.current) {
          try {
            recognition.start(audioTrack);
            setIsDefaultMicFallback(false);
          } catch (err: any) {
            if (err?.name === 'InvalidStateError') return;
            recognition.start();
            setIsDefaultMicFallback(Boolean(selectedDeviceIdRef.current));
          }
        } else {
          recognition.start();
          // Windows 기본 마이크 동기화가 성공했다면 모든 브라우저에서 선택한 마이크가 연결됨
          setIsDefaultMicFallback(!winSync.synced && isWhale && Boolean(selectedDeviceIdRef.current));
        }
      } catch (e: any) {
        if (e?.name !== 'InvalidStateError') {
          setIsListening(false);
          stopActiveStream();
        }
      }
    } finally {
      isStartingRef.current = false;
    }
  }, [setIsListening, startAudioLevelMeter, stopActiveStream, syncWindowsDefaultMic]);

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
          setPermissionStateRef.current(state);

          if (state === 'granted') {
            await refreshDevices();
            setIsListening(true);
          } else {
            // 페이지 진입 직후 브라우저 기본 팝업이 뜨지 않도록 자체 모달만 표시
            setIsModalOpenRef.current(true);
          }

          permissionStatus.onchange = () => {
            if (!mounted || !permissionStatus) return;
            const nextState = permissionStatus.state as MicPermissionState;
            setPermissionStateRef.current(nextState);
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
        setPermissionStateRef.current('prompt');
        setIsModalOpenRef.current(true);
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
  }, [isSpeechSupported, refreshDevices, setIsListening, stopActiveStream]);

  // 새 SpeechRecognition 인스턴스 생성 (이전 인스턴스 이벤트 해제 후 교체)
  const createRecognitionInstance = useCallback(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return null;

    if (recognitionRef.current) {
      const old = recognitionRef.current;
      old.onstart = null;
      old.onresult = null;
      old.onerror = null;
      old.onend = null;
      if (isRecognizingRef.current) {
        try { old.abort(); } catch { /* ignore */ }
        isRecognizingRef.current = false;
      }
    }

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true; // Show results while speaking
    const currentLang = SUPPORTED_LANGUAGES.find(l => l.code === sourceLangRef.current);
    recognition.lang = currentLang ? currentLang.locale : sourceLangRef.current;

    const commitTranscript = async (rawText: string) => {
      const cleaned = rawText.trim();
      if (!cleaned) return;

      if (interimFinalizeTimerRef.current !== null) {
        clearTimeout(interimFinalizeTimerRef.current);
        interimFinalizeTimerRef.current = null;
      }
      lastInterimRef.current = '';
      onInterimMessageRef.current('');

      // 침묵 자동 확정 직후 브라우저가 동일 문장을 isFinal로 다시 보낼 때 중복 번역 방지
      const now = Date.now();
      if (cleaned === lastCommittedRef.current.text && now - lastCommittedRef.current.at < 3000) {
        return;
      }
      lastCommittedRef.current = { text: cleaned, at: now };
      await processAndTranslateRef.current(cleaned);
    };

    recognition.onstart = () => {
      isRecognizingRef.current = true;
      consecutiveErrorsRef.current = 0;
      lastResultTimeRef.current = Date.now();
      setSpeechError(null);
    };

    recognition.onresult = async (event: any) => {
      isRecognizingRef.current = true;
      consecutiveErrorsRef.current = 0;
      lastResultTimeRef.current = Date.now();
      setSpeechError(null);
      let finalTranscript = '';
      let interimTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        } else {
          interimTranscript += event.results[i][0].transcript;
        }
      }

      // 최종 문장이 완성되었을 때
      if (finalTranscript.trim()) {
        await commitTranscript(finalTranscript);
        return;
      }

      // 상단 분할창으로 보여주기용 임시 텍스트 전달
      if (interimTranscript.trim()) {
        lastInterimRef.current = interimTranscript;
        onInterimMessageRef.current(interimTranscript);

        // 네이버 웨일 등 일부 엔진이 isFinal을 보내지 않고 임시 상태에 멈추는 경우 1.2초 침묵 시 자동 확정·번역
        // 단, 실제 마이크 음량(lastVoiceTimeRef)으로 아직 말하는 중이면 끊지 않고 말 끝날 때까지 대기
        const scheduleFinalize = (delayMs: number) => {
          if (interimFinalizeTimerRef.current !== null) {
            clearTimeout(interimFinalizeTimerRef.current);
          }
          interimFinalizeTimerRef.current = window.setTimeout(() => {
            interimFinalizeTimerRef.current = null;
            const pending = lastInterimRef.current.trim();
            if (!pending) return;

            const silenceMs = Date.now() - lastVoiceTimeRef.current;
            if (activeStreamRef.current && silenceMs < 800) {
              // 아직 목소리가 감지 중이므로 문장 뒷부분이 잘리지 않게 300ms 후 재확인
              scheduleFinalize(300);
              return;
            }

            commitTranscript(pending);
            // 다음 문장이 이전 임시 버퍼에 이어붙지 않도록 인식 세션만 가볍게 리셋
            if (isListeningRef.current) {
              try {
                recognition.stop();
              } catch {
                // ignore
              }
            }
          }, delayMs);
        };

        scheduleFinalize(1200);
      }
    };

    recognition.onerror = (event: any) => {
      console.error('Speech recognition error', event.error);
      if (event.error === 'not-allowed') {
        isRecognizingRef.current = false;
        setIsListening(false);
        stopActiveStream();
        setPermissionStateRef.current('denied');
        setIsModalOpenRef.current(true);
      } else if (event.error === 'service-not-allowed') {
        isRecognizingRef.current = false;
        setSpeechError('브라우저에서 음성 인식 서비스가 차단되었습니다.');
        setIsListening(false);
        stopActiveStream();
      } else if (event.error === 'no-speech' || event.error === 'aborted') {
        // 정상적인 무음 종료·중단은 무시하고 onend/워치독이 재시작
        return;
      } else {
        // audio-capture, network 등 일시적 오류는 즉시 마이크를 끄지 않고 최대 3회까지 자동 재연결 시도
        isRecognizingRef.current = false;
        consecutiveErrorsRef.current += 1;
        if (consecutiveErrorsRef.current <= 3 && isListeningRef.current) {
          if (restartTimerRef.current !== null) clearTimeout(restartTimerRef.current);
          restartTimerRef.current = window.setTimeout(() => {
            restartTimerRef.current = null;
            if (isListeningRef.current && !document.hidden) {
              restartRecognitionOnly();
            }
          }, 600);
          return;
        }

        const msg =
          event.error === 'audio-capture'
            ? '마이크 오디오 캡처에 실패했습니다. 다른 앱이나 윈도우 기본 마이크 설정을 확인해주세요.'
            : event.error === 'network'
              ? '음성 인식 서버 연결에 실패했습니다. 네트워크 상태를 확인하거나 Chrome 브라우저를 사용해 주세요.'
              : `음성 인식 오류: ${event.error}`;
        setSpeechError(msg);
        setIsListening(false);
        stopActiveStream();
      }
    };

    recognition.onend = () => {
      isRecognizingRef.current = false;
      // 종료 시점까지 확정되지 않은 임시 문장이 남아 있으면 유실되지 않도록 즉시 확정·번역 (단, TTS 재생 중단은 제외)
      if (!isTtsSpeakingRef.current && lastInterimRef.current.trim()) {
        commitTranscript(lastInterimRef.current);
      }

      // Automatically restart if it was supposed to be listening
      if (isListeningRef.current) {
        if (document.hidden) {
          // 브라우저 탭이 숨겨지면 크롬이 마이크를 강제로 끕니다. UI 상태를 꺼짐으로 동기화합니다.
          setIsListening(false);
          stopActiveStream();
        } else {
          // 웨일 ns_recog 등 네이티브 엔진 스레드 안정화를 위해 350ms 지연 후 새 인스턴스로 재시작
          if (restartTimerRef.current !== null) {
            clearTimeout(restartTimerRef.current);
          }
          restartTimerRef.current = window.setTimeout(() => {
            restartTimerRef.current = null;
            if (isListeningRef.current && !document.hidden) {
              restartRecognitionOnly();
            }
          }, 350);
        }
      }
    };

    recognitionRef.current = recognition;
    return recognition;
  }, [restartRecognitionOnly, setIsListening, stopActiveStream]);

  useEffect(() => {
    createRecognitionRef.current = createRecognitionInstance;
  }, [createRecognitionInstance]);

  // Initialize Speech Recognition (sourceLang 변경 시에만 재생성)
  useEffect(() => {
    const rec = createRecognitionInstance();
    if (rec && isListeningRef.current) {
      startRecognitionWithMic();
    }

    return () => {
      isRecognizingRef.current = false;
      if (recognitionRef.current) {
        const old = recognitionRef.current;
        old.onend = null;
        try { old.stop(); } catch { /* ignore */ }
      }
      stopActiveStream();
    };
  }, [sourceLang, createRecognitionInstance, startRecognitionWithMic, stopActiveStream]);

  // 자가 복구 워치독: 듣기 상태인데 엔진이 멈춰 있거나(미시작/좀비) 말소리가 들어오는데 4.5초간 무응답이면 자동 복구
  useEffect(() => {
    if (!isListening) return;

    const watchdogId = window.setInterval(() => {
      if (!isListeningRef.current || document.hidden || isStartingRef.current || restartTimerRef.current !== null) {
        return;
      }

      const now = Date.now();
      const notRunning = !isRecognizingRef.current;
      const voiceActive = now - lastVoiceTimeRef.current < 1500;
      const noResultForTooLong = voiceActive && now - lastResultTimeRef.current > 4500;

      if (notRunning || noResultForTooLong) {
        restartRecognitionOnly();
      }
    }, 1500);

    return () => clearInterval(watchdogId);
  }, [isListening, restartRecognitionOnly]);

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

  // Keep recognition state synced (선택된 마이크 변경 시 기존 인식 안전 종료 후 재시작)
  useEffect(() => {
    if (!recognitionRef.current) return;

    if (isListening) {
      try { recognitionRef.current.stop(); } catch { /* ignore */ }
      startRecognitionWithMic();
    } else {
      try { recognitionRef.current.stop(); } catch { /* ignore */ }
      stopActiveStream();
    }
  }, [isListening, selectedDeviceId, startRecognitionWithMic, stopActiveStream]);

  // Listen for custom toggle event and spacebar
  useEffect(() => {
    const attemptToggle = () => {
      // 마이크 설정(입력 테스트) 창이 열려 있는 동안에는 음성 인식 활성화 차단
      if (isMicModalOpen) {
        return;
      }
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
  }, [permissionState, setIsListening, isMicModalOpen]);

  // 초록색 고정단어/문장 창을 한 번 더 클릭하면 음성 녹음을 끄고 타이핑 입력창으로 커서 이동 + 반짝임 효과
  useEffect(() => {
    const handleFocusTypingInput = () => {
      setIsListening(false);
      textInputRef.current?.focus();
      setIsInputFlashing(true);
      if (flashTimerRef.current !== null) {
        clearTimeout(flashTimerRef.current);
      }
      flashTimerRef.current = window.setTimeout(() => {
        flashTimerRef.current = null;
        setIsInputFlashing(false);
      }, 1200);
    };

    window.addEventListener('focusTypingInput', handleFocusTypingInput);
    return () => {
      window.removeEventListener('focusTypingInput', handleFocusTypingInput);
      if (flashTimerRef.current !== null) {
        clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
    };
  }, [setIsListening]);

  // 타이핑 모드(마이크 꺼짐)일 때는 하단 입력창으로 커서 자동 이동 (TTS 일시중지·다른 입력 요소 편집 중 제외)
  useEffect(() => {
    if (!isListening && !isTtsSpeakingRef.current) {
      const active = document.activeElement as HTMLElement | null;
      const isEditingOther = active && (active.tagName === 'TEXTAREA' || active.tagName === 'SELECT');
      if (!isEditingOther) {
        textInputRef.current?.focus();
      }
    }
  }, [isListening, activeTarget]);

  // 번역 문장 스피커(TTS) 재생 중에는 마이크 음성인식을 일시 비활성화해 스피커 소리가 다시 입력되지 않도록 차단
  useEffect(() => {
    const handleTtsStart = () => {
      if (!isTtsSpeakingRef.current) {
        wasListeningBeforeTtsRef.current = isListeningRef.current;
      }
      isTtsSpeakingRef.current = true;

      if (interimFinalizeTimerRef.current !== null) {
        clearTimeout(interimFinalizeTimerRef.current);
        interimFinalizeTimerRef.current = null;
      }
      lastInterimRef.current = '';
      onInterimMessageRef.current('');

      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
      stopActiveStream();
      setIsListening(false);
    };

    const handleTtsEnd = () => {
      const shouldResume = wasListeningBeforeTtsRef.current;
      isTtsSpeakingRef.current = false;
      wasListeningBeforeTtsRef.current = false;
      if (shouldResume && !document.hidden) {
        setIsListening(true);
      }
    };

    window.addEventListener('ttsStart', handleTtsStart);
    window.addEventListener('ttsEnd', handleTtsEnd);
    return () => {
      window.removeEventListener('ttsStart', handleTtsStart);
      window.removeEventListener('ttsEnd', handleTtsEnd);
    };
  }, [setIsListening, stopActiveStream]);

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

    // 고정 단어창이 선택되어 있으면 실시간 대화 대신 고정 단어로 추가·번역
    if (activeTarget === 'keywords') {
      onAddKeyword(inputText);
      return;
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

  useEffect(() => {
    processAndTranslateRef.current = processAndTranslate;
  });

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    
    const inputText = text;
    setText(''); // Clear input immediately for better UX
    await processAndTranslate(inputText);
  };

  return (
    <>
      {(speechError || (isListening && isDefaultMicFallback)) && (
        <div className="bg-amber-50 dark:bg-amber-900/30 border-t border-amber-200 dark:border-amber-800 px-4 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center space-x-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            {speechError ||
              '현재 환경에서는 선택한 마이크가 아닌 시스템/브라우저 기본 마이크로 음성인식을 수행합니다. 음성이 입력되지 않으면 OS 기본 마이크를 확인해주세요.'}
          </span>
        </div>
      )}
      {!speechError && originalWinMicName && (
        <div className="bg-blue-50 dark:bg-blue-900/20 border-t border-blue-200 dark:border-blue-800 px-4 py-1.5 text-xs text-blue-700 dark:text-blue-300 flex items-center justify-between">
          <span>
            선택한 마이크가 시스템에 연결되었습니다. 창을 닫으면 원래 기본 마이크({originalWinMicName})로 자동 복원됩니다.
          </span>
          <button
            type="button"
            onClick={handleRestoreWindowsMic}
            className="ml-3 inline-flex items-center space-x-1 px-2 py-0.5 rounded bg-white dark:bg-slate-700 border border-blue-200 dark:border-blue-700 text-blue-700 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-slate-600 transition-colors shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            <span>지금 복원</span>
          </button>
        </div>
      )}
      <div className="bg-white dark:bg-slate-800 p-4 border-t border-slate-200 dark:border-slate-700 z-10 shadow-[0_-4px_6px_-1px_rgb(0,0,0,0.05)] flex items-center justify-between w-full gap-4">
        <form onSubmit={handleSubmit} className="flex items-center space-x-3 flex-1 min-w-0 pr-4">
          
          {/* 현재 입력 대상 표시 배지 */}
          <span
            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              activeTarget === 'keywords'
                ? 'bg-emerald-600 text-white'
                : 'bg-blue-600 text-white'
            }`}
            title="상단 실시간 번역 영역 또는 하단 고정단어/문장 영역을 클릭해 전환"
          >
            {activeTarget === 'keywords' ? '고정단어/문장' : '실시간 번역'}
          </span>

          {/* Text Input */}
          <input
            ref={textInputRef}
            data-main-typing-input="true"
            type="text"
            value={text}
            onFocus={() => {
              // 하단 입력창을 직접 클릭해 타이핑할 때도 음성 모드를 해제해 상태 배지를 타이핑으로 동기화
              if (isListeningRef.current) {
                setIsListening(false);
              }
            }}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              activeTarget === 'keywords'
                ? '고정단어/문장에 추가할 내용을 입력하거나 마이크로 말씀하세요...'
                : '실시간 번역할 텍스트를 입력하거나 마이크로 말씀하세요...'
            }
            className={`flex-1 min-w-0 px-4 py-3 rounded-xl border outline-none focus:ring-2 transition-all ${
              activeTarget === 'keywords'
                ? isInputFlashing
                  ? 'bg-emerald-100 dark:bg-emerald-900/60 border-emerald-500 text-emerald-950 dark:text-emerald-100 ring-4 ring-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.65)] animate-pulse placeholder-emerald-600/70'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-950 dark:text-emerald-100 focus:ring-emerald-500 placeholder-emerald-600/60 dark:placeholder-emerald-400/60'
                : isInputFlashing
                  ? 'bg-blue-100 dark:bg-blue-900/60 border-blue-500 text-blue-950 dark:text-blue-100 ring-4 ring-blue-400 shadow-[0_0_20px_rgba(59,130,246,0.65)] animate-pulse placeholder-blue-500/70'
                  : 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700 text-blue-950 dark:text-blue-100 focus:ring-blue-500 placeholder-blue-500/60 dark:placeholder-blue-400/60'
            }`}
          />

          {/* Submit Button */}
          <button
            type="submit"
            disabled={!text.trim()}
            className="p-4 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white rounded-full transition-colors flex items-center justify-center shrink-0"
          >
            <Send className="w-5 h-5" />
          </button>

          {/* Google Style Mic Toggle Button */}
          <button
            type="button"
            onClick={toggleListening}
            className={`relative w-14 h-14 rounded-full flex items-center justify-center transition-all duration-100 shadow-md shrink-0 ${
              isListening 
                ? 'bg-[#00a1f1]' 
                : 'bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600'
            }`}
            style={
              isListening
                ? {
                    transform: `scale(${1.05 + (micLevel / 100) * 0.22})`,
                    boxShadow: `0 0 ${10 + Math.round((micLevel / 100) * 34)}px rgba(0,161,241,${0.35 + (micLevel / 100) * 0.65})`,
                  }
                : undefined
            }
            title={isListening ? "마이크 끄기" : "마이크 켜기"}
          >
            {isListening ? (
              <div className="flex items-center justify-center space-x-[4px] relative z-10 h-[26px]">
                <div
                  className="w-[4px] h-[26px] bg-slate-900 rounded-full origin-center transition-transform duration-75"
                  style={{ transform: `scaleY(${0.2 + Math.min(1, micLevel / 100) * 0.7})` }}
                ></div>
                <div
                  className="w-[4px] h-[26px] bg-slate-900 rounded-full origin-center transition-transform duration-75"
                  style={{ transform: `scaleY(${0.2 + Math.min(1, micLevel / 100) * 0.8})` }}
                ></div>
                <div
                  className="w-[4px] h-[26px] bg-slate-900 rounded-full origin-center transition-transform duration-75"
                  style={{ transform: `scaleY(${0.2 + Math.min(1, micLevel / 100) * 0.6})` }}
                ></div>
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
    </>
  );
}
