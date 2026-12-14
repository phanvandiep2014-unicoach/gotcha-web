// POST /api/speaking-grade  { answers: [{ part, question, transcript, annotated, source, durationSec, fluency, pron }] }
// → { ok, mock, report } — báo cáo giám khảo: band từng tiêu chí có trích dẫn và mốc thời gian,
// (vercel.json chuyển /api/speaking-grade tới /api/pronounce?mode=...: gói Vercel Hobby chỉ cho 12 function.)
//   lỗi gắn mã Precisely, nhận xét theo Part, câu mẫu cao hơn một band.
//
// Không nhận âm thanh: âm thanh đã đi qua /api/speaking-chunk. Ở đây chỉ có chữ và số đo.
// Mỗi lần chấm tốn tiền Claude, nên có hạn mức theo ngày (đếm số lần chấm, không phải giây):
//   - đã đăng nhập: PRECISELY_GRADES_PER_DAY (mặc định 10);
//   - chưa đăng nhập: 1 lần mỗi ngày mỗi máy, và tối đa PRECISELY_ANON_GRADES_PER_DAY cho cả hệ thống.
// Lỗi phía Claude: báo lỗi, không trừ lượt, không bịa điểm. Client giữ nguyên bảng điểm cũ.
import { getSession } from "./session.js";
import { ipKey } from "./quota.js";
import { getUsageSeconds, addUsageSeconds } from "./db.js";
import { sameOrigin, periodKey } from "./quota-rules.js";
import { sanitizeAnswers, finalizeReport, mockRawReport, totalWords } from "./examiner-rules.js";
import { gradeWithClaude, ExaminerError, EXAMINER_MODEL } from "./examiner.js";

const PER_USER = Number(process.env.PRECISELY_GRADES_PER_DAY || 10);
const ANON_TOTAL = Number(process.env.PRECISELY_ANON_GRADES_PER_DAY || 50);

const originOf = (req) => ({
  host: req.headers["x-forwarded-host"] || req.headers.host || "",
  source: req.headers.origin || req.headers.referer || "",
});


async function allowance(req, session) {
  const day = periodKey("day");
  try {
    if (session?.sub) {
      const used = await getUsageSeconds("grade:" + session.sub, day);
      return used < PER_USER ? { ok: true, keys: ["grade:" + session.sub], left: PER_USER - used - 1 }
        : { ok: false, message: `Hôm nay bạn đã dùng hết ${PER_USER} lượt chấm chi tiết. Lượt mới có vào ngày mai.` };
    }
    const mine = "grade:" + ipKey(req);
    const [u, all] = await Promise.all([getUsageSeconds(mine, day), getUsageSeconds("grade:anon", day)]);
    if (u >= 1) return { ok: false, message: "Lượt chấm chi tiết miễn phí hôm nay đã dùng. Đăng nhập để có thêm lượt nhé." };
    if (all >= ANON_TOTAL) return { ok: false, message: "Lượt chấm thử miễn phí hôm nay đã hết. Đăng nhập để chấm tiếp nhé." };
    return { ok: true, keys: [mine, "grade:anon"], left: 0 };
  } catch (e) {
    // Như hạn mức phút nói: đồng hồ hỏng thì mở, nhưng ghi log to.
    console.error("[speaking-grade] allowance check failed, failing open:", e?.message);
    return { ok: true, keys: [], left: null, degraded: true };
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
  if (!sameOrigin(originOf(req))) return res.status(403).json({ error: "cross_origin" });

  const answers = sanitizeAnswers(req.body && req.body.answers);
  if (!answers.length) return res.status(400).json({ error: "missing_answers" });
  if (totalWords(answers) < 5) {
    return res.status(200).json({ ok: false, reason: "too_little_speech", message: "Bài nói chưa đủ dài để chấm chi tiết. Bạn thử trả lời đầy đủ hơn nhé." });
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(200).json({ ok: true, mock: true, report: finalizeReport(mockRawReport(answers), answers) });
  }

  const session = getSession(req);
  const allow = await allowance(req, session);
  if (!allow.ok) return res.status(429).json({ error: "grade_limit", message: allow.message, signedIn: !!session?.sub });

  try {
    const { raw, usage, model } = await gradeWithClaude(answers);
    await Promise.all(allow.keys.map((k) => addUsageSeconds(k, periodKey("day"), 1).catch(() => {})));
    const report = finalizeReport(raw, answers);
    console.log("[speaking-grade] graded", JSON.stringify({ model, words: report.words, overall: report.overall, usage, adj: report.adjustments }));
    return res.status(200).json({
      ok: true, mock: false, model: model || EXAMINER_MODEL, report,
      usage: usage ? { input: usage.input_tokens, output: usage.output_tokens } : null,
      gradesLeftToday: allow.left,
    });
  } catch (e) {
    const fe = e instanceof ExaminerError ? e : new ExaminerError("unknown", "Chưa chấm được bài này. Bạn thử lại nhé.");
    return res.status(200).json({ ok: false, reason: fe.code, retry: fe.retry, message: fe.message + " Chưa trừ lượt chấm." });
  }
}
