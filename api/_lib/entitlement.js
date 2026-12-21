// Gói NÓI của một tài khoản — hỏi WriteRight (nơi thu tiền duy nhất cho cả hai app).
// GET {WRITERIGHT_URL}/api/entitlement?email=...  header x-unicoach-key: PRECISELY_ENTITLEMENT_SECRET
// WriteRight trả speak_plan ĐÃ TÍNH HẠN ('free' khi hết hạn).
//
// Trước 02/11/2026 Precisely chưa từng gọi endpoint này: planFor(session) luôn ra 'free', nên
// người đã mua Speak/Duo cũng chỉ có 15 phút dùng thử. File này vá lỗ đó.
//
// Lỗi mạng / thiếu cấu hình → 'free' (không bao giờ mở hạn mức trả phí khi không chắc).
// Cache trong bộ nhớ 5 phút cho mỗi email để không gọi WriteRight ở mọi lượt ghi âm.
const TTL_MS = 5 * 60 * 1000;
const cache = new Map();

export async function entitledSpeakPlan(session) {
  return (await entitlementInfo(session)).plan;
}

// Đủ quyền lợi một lần gọi: gói nói, Laureate (21/12/2026: "nói lại câu" so trước/sau), học viên trung tâm.
// Lỗi hoặc thiếu cấu hình → mọi thứ về mức thấp nhất (free, không Laureate).
export async function entitlementInfo(session) {
  const NONE = { plan: "free", laureate: false, enrolled: false };
  const email = String(session?.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) return NONE;
  const hit = cache.get(email);
  if (hit && hit.until > Date.now()) return hit.info;

  const base = (process.env.WRITERIGHT_URL || "https://writeright.unicoach.vn").replace(/\/+$/, "");
  const key = process.env.PRECISELY_ENTITLEMENT_SECRET;
  if (!key) {
    console.error("[entitlement] thieu PRECISELY_ENTITLEMENT_SECRET — moi tai khoan tinh la free");
    return NONE;
  }
  let plan = "free", laureate = false, enrolled = false;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch(`${base}/api/entitlement?email=${encodeURIComponent(email)}`, {
      headers: { "x-unicoach-key": key }, signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (r.ok) {
      const j = await r.json();
      if (typeof j.speak_plan === "string") plan = j.speak_plan;
      laureate = j.laureate === true;
      enrolled = j.enrolled === true;
    } else {
      console.error("[entitlement] WriteRight tra", r.status);
      return NONE;   // không cache lỗi
    }
  } catch (e) {
    console.error("[entitlement] goi WriteRight loi:", e?.message);
    return NONE;
  }
  const info = { plan, laureate, enrolled };
  cache.set(email, { info, until: Date.now() + TTL_MS });
  return info;
}
