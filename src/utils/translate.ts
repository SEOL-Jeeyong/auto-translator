export async function translateText(text: string, sourceLang: string, targetLang: string): Promise<string> {
  if (!text.trim()) return '';
  if (sourceLang === targetLang) return text;

  const tryClients5 = async (): Promise<string> => {
    const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${sourceLang}&tl=${targetLang}&q=${encodeURIComponent(text)}`;
    const response = await fetch(url);
    if (!response.ok) return '';
    const data = await response.json();
    if (Array.isArray(data)) {
      const joined = data
        .map((item) => (Array.isArray(item) ? item[0] : item))
        .filter((s): s is string => typeof s === 'string')
        .join('')
        .trim();
      return joined;
    }
    return '';
  };

  const tryGtxFallback = async (): Promise<string> => {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sourceLang}&tl=${targetLang}&dt=t&q=${encodeURIComponent(text)}`;
    const response = await fetch(url);
    if (!response.ok) return '';
    const data = await response.json();
    if (Array.isArray(data) && Array.isArray(data[0])) {
      return data[0]
        .map((seg: unknown) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('')
        .trim();
    }
    return '';
  };

  try {
    let result = await tryClients5();
    if (result) return result;

    // 1차 실패·빈 응답 시 0.3초 후 대체 엔드포인트(gtx)로 폴백
    await new Promise(resolve => setTimeout(resolve, 300));
    result = await tryGtxFallback();
    if (result) return result;

    return '번역 오류 발생';
  } catch (error) {
    console.error('Translation error:', error);
    try {
      const fallback = await tryGtxFallback();
      if (fallback) return fallback;
    } catch {
      // ignore
    }
    return '번역 오류 발생';
  }
}
