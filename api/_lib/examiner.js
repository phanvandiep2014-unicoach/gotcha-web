// Gọi Claude làm giám khảo Speaking. Phần quy tắc (prompt, schema, chốt điểm) ở examiner-rules.js.
import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT, REPORT_SCHEMA, buildUserContent } from "./examiner-rules.js";

export const EXAMINER_MODEL = process.env.PRECISELY_EXAMINER_MODEL || "claude-opus-5-5";
const EFFORT = process.env.PRECISELY_EXAMINER_EFFORT || "medium";

let client = null;
/** Chỉ dùng trong test: thay client thật bằng client giả để không gọi mạng, không tốn tiền. */
export function _setClientForTest(c) { client = c; }
function getClient() {
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 110_000 });
  return client;
}

/** Lỗi đã dịch sang tiếng Việt cho học viên; `retry` cho biết thử lại sau có ích không. */
export class ExaminerError extends Error {
  constructor(code, message, retry = true) { super(message); this.code = code; this.retry = retry; }
}

function friendly(e) {
  if (e instanceof ExaminerError) return e;
  if (e instanceof Anthropic.RateLimitError) return new ExaminerError("rate_limited", "Máy chấm đang quá tải. Bạn thử lại sau vài phút nhé.");
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
    return new ExaminerError("config", "Máy chấm chưa được cấu hình đúng. Đội Precisely đã được báo.", false);
  if (e instanceof Anthropic.APIConnectionTimeoutError || e instanceof Anthropic.APIConnectionError)
    return new ExaminerError("network", "Kết nối tới máy chấm bị gián đoạn. Bạn thử lại nhé.");
  if (e instanceof Anthropic.APIError && e.status >= 500)
    return new ExaminerError("vendor", "Máy chấm tạm lỗi. Bạn thử lại sau ít phút nhé.");
  return new ExaminerError("unknown", "Chưa chấm được bài này. Bạn thử lại nhé.");
}

/**
 * Chấm cả bài. Trả { raw, usage, model }. `raw` là JSON đúng schema, chưa qua finalizeReport.
 * Ném ExaminerError khi không chấm được; tuyệt đối không bịa điểm thay.
 */
export async function gradeWithClaude(answers) {
  try {
    const stream = getClient().beta.messages.stream({
      model: EXAMINER_MODEL,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: buildUserContent(answers) }],
      output_config: { effort: EFFORT, format: { type: "json_schema", schema: REPORT_SCHEMA } },
      // Khi bộ lọc an toàn từ chối, máy chủ Anthropic tự chuyển sang mô hình dự phòng phù hợp.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw new ExaminerError("refusal", "Máy chấm không chấm được nội dung này. Bạn thử bài khác nhé.", false);
    if (msg.stop_reason === "max_tokens") throw new ExaminerError("too_long", "Bài nói dài quá mức máy chấm xử lý trong một lần. Bạn thử lại nhé.");
    const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    let raw;
    try { raw = JSON.parse(text); } catch { throw new ExaminerError("bad_output", "Máy chấm trả kết quả lỗi. Bạn thử lại nhé."); }
    return { raw, usage: msg.usage || null, model: msg.model || EXAMINER_MODEL };
  } catch (e) {
    const fe = friendly(e);
    if (!(e instanceof ExaminerError)) console.error("[examiner] Claude failed:", e?.status || "", e?.message);
    throw fe;
  }
}
