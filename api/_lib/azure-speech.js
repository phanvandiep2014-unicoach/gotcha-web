// Azure Speech, REST âm thanh ngắn: nghe một đoạn ≤30 giây của bài nói tự do.
//
// REST short-audio chỉ chấm phát âm khi có ReferenceText (bài đọc theo mẫu). Bài thi Speaking là
// nói tự do, nên mỗi đoạn được gửi hai lần:
//   1. nhận dạng giọng nói (detailed) → lấy chính lời học viên nói;
//   2. chấm phát âm với ReferenceText = lời vừa nhận dạng → điểm từng từ, từng âm và mốc thời gian.
// Hai lần gọi nghĩa là chi phí Azure gấp đôi số giây âm thanh. Học viên chỉ bị trừ hạn mức một lần.
//
// Module này không biết gì về hạn mức hay HTTP request của học viên: nhận WAV, trả dữ liệu đã chuẩn hoá.

const TICKS = 1e7; // Azure dùng đơn vị 100 nano giây

function endpoint(region) {
  return `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed`;
}

async function post(region, key, wav, extraHeaders = {}) {
  const r = await fetch(endpoint(region), {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": key,
      "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000",
      Accept: "application/json",
      ...extraHeaders,
    },
    body: wav,
  });
  if (!r.ok) {
    const err = new Error(`azure_http_${r.status}`);
    err.status = r.status;
    throw err;
  }
  return r.json();
}

/** Lần 1: lời học viên nói, dạng lexical (không dấu câu) để làm ReferenceText, và Display để hiển thị. */
export async function recognize(wav, { region, key }) {
  const json = await post(region, key, wav);
  if (json.RecognitionStatus !== "Success") return { status: json.RecognitionStatus || "NoMatch", lexical: "", display: "" };
  const nb = (json.NBest && json.NBest[0]) || {};
  return { status: "Success", lexical: String(nb.Lexical || "").trim(), display: String(nb.Display || json.DisplayText || "").trim() };
}

/** Lần 2: chấm phát âm so với chính lời đã nhận dạng. */
export async function assess(wav, refText, { region, key }) {
  const cfg = Buffer.from(JSON.stringify({
    ReferenceText: refText,
    GradingSystem: "HundredMark",
    Granularity: "Phoneme",
    Dimension: "Comprehensive",
    EnableProsodyAssessment: true,
  })).toString("base64");
  const json = await post(region, key, wav, { "Pronunciation-Assessment": cfg });
  if (json.RecognitionStatus !== "Success") return { status: json.RecognitionStatus || "NoMatch" };
  return { status: "Success", ...normalizeAssessment(json) };
}

const r0 = (x) => (Number.isFinite(x) ? Math.round(x) : null);

/** JSON chấm phát âm của Azure → { scores, words[{w,start,end,acc,err}], weakPhonemes }. Thời gian tính bằng giây. */
export function normalizeAssessment(json) {
  const nb = (json.NBest && json.NBest[0]) || {};
  const pa = nb.PronunciationAssessment || nb || {};
  const words = (nb.Words || []).map((w) => {
    const start = Number(w.Offset) / TICKS, dur = Number(w.Duration) / TICKS;
    const wpa = w.PronunciationAssessment || w;
    return {
      w: String(w.Word || ""),
      start: Number.isFinite(start) ? +start.toFixed(2) : null,
      end: Number.isFinite(start + dur) ? +(start + dur).toFixed(2) : null,
      acc: r0(wpa.AccuracyScore),
      err: String(wpa.ErrorType || "None"),
    };
  });
  const phon = [];
  for (const w of nb.Words || []) for (const p of w.Phonemes || []) {
    const acc = (p.PronunciationAssessment || p).AccuracyScore;
    if (Number.isFinite(acc)) phon.push({ p: String(p.Phoneme), acc: Math.round(acc) });
  }
  // Âm yếu: trung bình theo từng âm, chỉ tính âm xuất hiện ≥2 lần để một lần nói vấp không thành "âm yếu".
  const by = new Map();
  for (const x of phon) { const e = by.get(x.p) || { n: 0, s: 0 }; e.n++; e.s += x.acc; by.set(x.p, e); }
  const weakPhonemes = [...by.entries()].filter(([, e]) => e.n >= 2)
    .map(([p, e]) => ({ p, acc: Math.round(e.s / e.n), n: e.n }))
    .sort((a, b) => a.acc - b.acc).slice(0, 6);
  return {
    scores: {
      pron: r0(pa.PronScore ?? pa.AccuracyScore),
      accuracy: r0(pa.AccuracyScore), fluency: r0(pa.FluencyScore),
      completeness: r0(pa.CompletenessScore), prosody: r0(pa.ProsodyScore),
    },
    words,
    weakPhonemes,
  };
}

/**
 * Dữ liệu giả lập khi chưa có key Azure: tách hintText (bản chép của trình duyệt) thành từ,
 * rải đều trên thời lượng đoạn. Không phải điểm thật; luôn gắn mock:true để giao diện nói rõ.
 */
export function mockChunk(hintText, seconds) {
  const words = String(hintText || "").split(/\s+/).filter(Boolean).slice(0, 120);
  const n = Math.max(1, words.length);
  const step = Math.max(0.25, (seconds || n * 0.4) / n);
  let h = 0;
  for (const ch of String(hintText || "x")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const base = 64 + (h % 20);
  return {
    mock: true,
    text: words.join(" "),
    scores: { pron: base, accuracy: base, fluency: Math.min(99, base + 5), completeness: 100, prosody: Math.min(99, base + 2) },
    words: words.map((w, i) => {
      const acc = Math.max(35, Math.min(99, base + (((h >>> (i % 24)) % 31) - 15)));
      return { w, start: +(i * step).toFixed(2), end: +(i * step + step * 0.8).toFixed(2), acc, err: acc < 55 ? "Mispronunciation" : "None" };
    }),
    weakPhonemes: [{ p: "th", acc: Math.max(30, base - 25), n: 2 }, { p: "z", acc: Math.max(30, base - 18), n: 2 }],
  };
}
