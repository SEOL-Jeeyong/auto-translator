// 중복 클릭 시 이전 발화의 onend가 마이크를 미리 다시 켜지 않도록 세션 ID로 구분
let currentTtsId = 0;
let ttsEndTimer: number | null = null;

// 기기 내장 음성 대신 자연스러운 클라우드 음성(Google/Online)을 우선 선택해 읽고,
// 재생 중에는 마이크 음성인식을 일시 중단(하울링·오인식 방지)했다가 종료 후 자동 복구
export function speakWithMicPause(text: string, lang: string) {
  if (!text || !('speechSynthesis' in window)) return;

  const myId = ++currentTtsId;
  if (ttsEndTimer !== null) {
    window.clearTimeout(ttsEndTimer);
    ttsEndTimer = null;
  }

  // 마이크 입력 즉시 일시 중단 신호 전달
  window.dispatchEvent(new Event('ttsStart'));

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang;

  const voices = window.speechSynthesis.getVoices();
  const bestVoice =
    voices.find((v) => v.lang.startsWith(lang) && v.name.includes('Google')) ||
    voices.find((v) => v.lang.startsWith(lang) && v.name.includes('Online')) ||
    voices.find((v) => v.lang.startsWith(lang));
  if (bestVoice) {
    utterance.voice = bestVoice;
  }

  const finish = () => {
    if (myId !== currentTtsId) return;
    // 스피커 잔향이 마이크에 들어가지 않도록 500ms 여유 후 복구 신호 전달
    ttsEndTimer = window.setTimeout(() => {
      ttsEndTimer = null;
      if (myId !== currentTtsId) return;
      window.dispatchEvent(new Event('ttsEnd'));
    }, 500);
  };

  utterance.onend = finish;
  utterance.onerror = finish;

  window.speechSynthesis.speak(utterance);
}
