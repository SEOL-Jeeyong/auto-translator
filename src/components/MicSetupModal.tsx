import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Settings2, X, Check, AlertCircle, Volume2 } from 'lucide-react';

export type MicPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported';

interface MicSetupModalProps {
  isOpen: boolean;
  permissionState: MicPermissionState;
  devices: MediaDeviceInfo[];
  selectedDeviceId: string;
  onSelectDevice: (deviceId: string) => void;
  onRequestPermission: () => Promise<boolean>;
  onStartListening: () => void;
  onClose: () => void;
  variant?: 'modal' | 'dropdown';
}

export default function MicSetupModal({
  isOpen,
  permissionState,
  devices,
  selectedDeviceId,
  onSelectDevice,
  onRequestPermission,
  onStartListening,
  onClose,
  variant = 'modal',
}: MicSetupModalProps) {
  const [isRequesting, setIsRequesting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const testStreamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // 권한이 허용된 상태에서 모달이 열려 있으면 선택된 마이크의 실시간 입력 레벨 측정
  useEffect(() => {
    if (!isOpen || permissionState !== 'granted') {
      return;
    }

    let cancelled = false;

    const startMeter = async () => {
      try {
        const constraints: MediaStreamConstraints = {
          audio: selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : true,
        };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        testStreamRef.current = stream;

        const AudioContextClass =
          window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioContextClass();
        audioCtxRef.current = audioCtx;

        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);

        const dataArray = new Uint8Array(analyser.fftSize);
        const updateLevel = () => {
          if (cancelled) return;
          analyser.getByteTimeDomainData(dataArray);
          let sumSq = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const normalized = (dataArray[i] - 128) / 128;
            sumSq += normalized * normalized;
          }
          const rms = Math.sqrt(sumSq / dataArray.length);
          const level = rms < 0.008 ? 0 : Math.min(100, Math.round(Math.pow(rms * 5.5, 0.75) * 100));
          setMicLevel(level);
          animFrameRef.current = requestAnimationFrame(updateLevel);
        };
        updateLevel();
      } catch {
        // 장치 접근 실패 시 레벨 미터만 비활성화
        setMicLevel(0);
      }
    };

    startMeter();

    return () => {
      cancelled = true;
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      if (testStreamRef.current) {
        testStreamRef.current.getTracks().forEach((t) => t.stop());
        testStreamRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      setMicLevel(0);
    };
  }, [isOpen, permissionState, selectedDeviceId]);

  if (!isOpen) return null;

  const handleAllowClick = async () => {
    setIsRequesting(true);
    setErrorMessage(null);
    const granted = await onRequestPermission();
    setIsRequesting(false);
    if (!granted) {
      setErrorMessage('마이크 권한이 허용되지 않았습니다. 브라우저 설정을 확인해주세요.');
    }
  };

  const handleConfirmAndStart = () => {
    onStartListening();
    onClose();
  };

  const panel = (
    <div
      className={
        variant === 'dropdown'
          ? 'w-max min-w-[460px] max-w-[92vw] rounded-2xl bg-white dark:bg-slate-800 shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden'
          : 'w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-800 shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden'
      }
      role={variant === 'dropdown' ? 'menu' : undefined}
    >
        {/* 상단 헤더 */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-700">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400">
              {permissionState === 'denied' ? (
                <MicOff className="w-5 h-5" />
              ) : (
                <Settings2 className="w-5 h-5" />
              )}
            </div>
            <h2 id="mic-modal-title" className="text-lg font-bold text-slate-800 dark:text-white">
              마이크 권한 및 장치 설정
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-700 transition-colors"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 본문 */}
        <div className="px-6 py-5 space-y-5">
          {permissionState === 'prompt' && (
            <>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 p-4 space-y-2">
                <div className="flex items-center space-x-2 text-slate-800 dark:text-slate-100 font-semibold">
                  <Mic className="w-4 h-4 text-blue-500" />
                  <span>음성 인식을 위해 마이크 사용이 필요합니다</span>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  마이크를 허용하면 실시간 음성 번역과 원하는 마이크 장치 선택 기능을 사용할 수 있습니다.
                  텍스트 입력만 사용하려면 아래에서 건너뛸 수 있습니다.
                </p>
              </div>

              {errorMessage && (
                <div className="flex items-start space-x-2 rounded-xl bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 p-3 text-sm text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <p className="text-xs text-slate-400 dark:text-slate-500">
                * 브라우저 보안 정책상 &apos;마이크 허용하기&apos;를 누르면 브라우저 확인 창이 1회 표시될 수 있습니다.
              </p>
            </>
          )}

          {permissionState === 'denied' && (
            <div className="rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-4 space-y-2">
              <div className="flex items-center space-x-2 text-red-700 dark:text-red-300 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>마이크 권한이 차단되어 있습니다</span>
              </div>
              <p className="text-sm text-red-600 dark:text-red-300/90 leading-relaxed">
                브라우저 주소창 왼쪽의 자물쇠(또는 설정) 아이콘을 눌러 마이크 권한을 &apos;허용&apos;으로 변경한 뒤,
                아래 &apos;권한 다시 확인&apos; 버튼을 눌러주세요.
              </p>
            </div>
          )}

          {permissionState === 'unsupported' && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 p-4 text-sm text-amber-700 dark:text-amber-300">
              현재 브라우저는 음성 인식 또는 마이크 장치 조회를 지원하지 않습니다. Chrome 또는 Edge 브라우저를 권장합니다.
            </div>
          )}

          {permissionState === 'granted' && (
            <div className="space-y-4">
              <div>
                <p
                  id="mic-device-list-label"
                  className="block text-sm font-semibold text-slate-700 dark:text-slate-200 mb-2"
                >
                  음성 인식에 사용할 마이크 선택
                </p>
                <div
                  role="radiogroup"
                  aria-labelledby="mic-device-list-label"
                  className="space-y-1.5"
                >
                  {[
                    { id: '', label: '시스템 기본 마이크' },
                    ...devices.map((device, index) => ({
                      id: device.deviceId,
                      label: device.label || `마이크 ${index + 1}`,
                    })),
                  ].map((item, idx) => {
                    const isSelected = selectedDeviceId === item.id;
                    return (
                      <button
                        key={item.id || `default-${idx}`}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => onSelectDevice(item.id)}
                        className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left text-sm whitespace-nowrap transition-colors ${
                          isSelected
                            ? 'bg-blue-50 dark:bg-blue-900/40 border-blue-400 dark:border-blue-500 text-blue-700 dark:text-blue-200 font-semibold shadow-sm'
                            : 'bg-slate-50 dark:bg-slate-700/60 border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Mic
                            className={`w-4 h-4 shrink-0 ${
                              isSelected ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-400'
                            }`}
                          />
                          <span className="whitespace-nowrap truncate">{item.label}</span>
                        </span>
                        {isSelected && (
                          <Check className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 실시간 입력 레벨 미터 */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                  <span className="flex items-center space-x-1.5">
                    <Volume2 className="w-4 h-4 text-blue-500" />
                    <span>마이크 입력 테스트</span>
                  </span>
                  <span>{micLevel > 5 ? '소리 감지됨' : '말씀해 보세요'}</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all duration-75"
                    style={{ width: `${micLevel}%` }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 하단 버튼 */}
        <div className="flex items-center justify-end space-x-2.5 px-6 py-4 bg-slate-50 dark:bg-slate-900/40 border-t border-slate-200 dark:border-slate-700">
          {permissionState === 'prompt' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
              >
                텍스트만 사용
              </button>
              <button
                type="button"
                onClick={handleAllowClick}
                disabled={isRequesting}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white transition-colors flex items-center space-x-1.5"
              >
                <Mic className="w-4 h-4" />
                <span>{isRequesting ? '권한 확인 중...' : '마이크 허용하기'}</span>
              </button>
            </>
          )}

          {permissionState === 'denied' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors"
              >
                텍스트만 사용
              </button>
              <button
                type="button"
                onClick={handleAllowClick}
                disabled={isRequesting}
                className="px-4 py-2 rounded-xl text-sm font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white transition-colors"
              >
                {isRequesting ? '확인 중...' : '권한 다시 확인'}
              </button>
            </>
          )}

          {permissionState === 'unsupported' && (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-white transition-colors"
            >
              확인
            </button>
          )}

          {permissionState === 'granted' && (
            <button
              type="button"
              onClick={handleConfirmAndStart}
              className="px-4 py-2 rounded-xl text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors flex items-center space-x-1.5"
            >
              <Check className="w-4 h-4" />
              <span>이 마이크로 음성인식 시작</span>
            </button>
          )}
        </div>
      </div>
  );

  if (variant === 'dropdown') {
    return (
      <div
        className="absolute top-full right-0 mt-2 z-50"
        aria-label="마이크 설정 드롭다운"
      >
        {panel}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mic-modal-title"
    >
      {panel}
    </div>
  );
}
