// POST /api/speaking-chunk  { audio: <base64 WAV 16k mono ≤30s>, hintText?: "<bản chép của trình duyệt>" }
// → { ok, mock, text, scores, words[{w,start,end,acc,err}], weakPhonemes, remainingSeconds }
// (vercel.json chuyển /api/speaking-chunk tới /api/pronounce?mode=...: gói Vercel Hobby chỉ cho 12 function.)
//
// Một đoạn của một câu trả lời trong bài thi Speaking. Client tự cắt câu trả lời thành các đoạn
// ≤28 giây tại chỗ im lặng nhất rồi gửi lần lượt. Endpoint này TIÊU TIỀN như /api/pronounce nên
// giữ đúng các chốt chặn: cùng nguồn, giới hạn độ dài, hạn mức phút nói (trừ một lần cho mỗi giây
// âm thanh, dù Azure được gọi hai lần).
//
// Azure đã cấu hình mà lỗi: không trả dữ liệu giả, không trừ phút. Client sẽ quay về bản chép
// của trình duyệt cho câu đó.
import { getSession } from "./session.js";
import { checkQuota, recordUsage } from "./quota.js";
import { wavSeconds, sameOrigin, MAX_CLIP_SECONDS } from "./quota-rules.js";
import { recognize, assess, mockChunk } from "./azure-speech.js";

const originOf = (req) => ({
  host: req.headers["x-forwarded-host"] || req.headers.host || "",
  source: req.headers.origin || req.headers.referer || "",
});


export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
  if (!sameOrigin(originOf(req))) return res.status(403).json({ error: "cross_origin" });

  const audioB64 = (req.body && req.body.audio) || "";
  const hintText = String((req.body && req.body.hintText) || "").slice(0, 2000);
  if (!audioB64) return res.status(400).json({ error: "missing_audio" });

  let audio;
  try { audio = Buffer.from(audioB64, "base64"); } catch { return res.status(400).json({ error: "bad_audio" }); }
  const seconds = wavSeconds(audio);
  if (!(seconds > 0.3)) return res.status(200).json({ ok: false, reason: "empty_audio" });
  if (seconds > MAX_CLIP_SECONDS) {
    return res.status(413).json({ error: "clip_too_long", maxSeconds: MAX_CLIP_SECONDS });
  }

  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) return res.status(200).json({ ok: true, ...mockChunk(hintText, seconds), seconds: +seconds.toFixed(2) });

  const session = getSession(req);
  const verdict = await checkQuota(req, session, seconds);
  if (!verdict.ok) {
    return res.status(429).json({
      error: verdict.reason, message: verdict.message,
      remainingSeconds: verdict.remaining ?? 0, signedIn: !!session?.sub,
    });
  }

  try {
    const rec = await recognize(audio, { region, key });
    // Azure đã nhận âm thanh: tính phí dù kết quả nhận dạng ra sao.
    await recordUsage(req, session, seconds);
    if (rec.status !== "Success" || !rec.lexical) {
      return res.status(200).json({ ok: true, mock: false, silent: true, text: "", words: [], scores: null, weakPhonemes: [], seconds: +seconds.toFixed(2) });
    }
    let pa = null;
    try { pa = await assess(audio, rec.lexical, { region, key }); }
    catch (e) { console.error("[speaking-chunk] assess failed:", e?.message); }
    const ok = pa && pa.status === "Success";
    return res.status(200).json({
      ok: true, mock: false,
      text: rec.display || rec.lexical,
      scores: ok ? pa.scores : null,
      words: ok ? pa.words : [],
      weakPhonemes: ok ? pa.weakPhonemes : [],
      seconds: +seconds.toFixed(2),
      remainingSeconds: verdict.remaining != null ? Math.max(0, Math.round(verdict.remaining - seconds)) : undefined,
    });
  } catch (e) {
    console.error("[speaking-chunk] Azure failed:", e?.message);
    return res.status(200).json({ ok: false, reason: "vendor_error", message: "Máy nghe tạm lỗi, câu này dùng bản chép của trình duyệt. Chưa trừ phút." });
  }
}
