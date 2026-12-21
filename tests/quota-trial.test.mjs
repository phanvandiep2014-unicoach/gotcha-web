// Gói Thử sức 49k (19/12/2026): 15 phút, ô đếm riêng, không dính vào 15 phút Thử miễn phí.
// Chạy: node --test tests/*.test.mjs
import test from "node:test";
import assert from "node:assert";
import { PLANS, periodKey, planFor } from "../api/_lib/quota-rules.js";

test("gói trial có 15 phút, ô đếm riêng 'pack'", () => {
  assert.equal(PLANS.trial.seconds, 15 * 60);
  assert.equal(periodKey(PLANS.trial.window), "pack");
  assert.notEqual(periodKey(PLANS.trial.window), periodKey(PLANS.free.window));
});
test("WriteRight trả speak_plan 'trial' thì dùng đúng gói trial; gói lạ vẫn về free", () => {
  assert.equal(planFor({ plan: "trial" }), "trial");
  assert.equal(planFor({ plan: "khong-co" }), "free");
});
test("giữ nguyên các gói đang bán", () => {
  assert.deepEqual([PLANS.scholar.seconds, PLANS.laureate.seconds], [45 * 60, 90 * 60]);
});
