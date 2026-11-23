import assert from "node:assert/strict";
import test from "node:test";
import { composeMessage, deliveryRequestSchema } from "../src/delivery_service.js";

test("a donor receipt preserves the receipt decision and exact amount", () => {
  const input = deliveryRequestSchema.parse({
    kind: "donor_receipt",
    to: "maya@example.org",
    donor_name: "Maya",
    amount: 75.5,
    receipt_number: "GIVE-1042"
  });

  const message = composeMessage(input);

  assert.equal(message.subject, "Receipt GIVE-1042");
  assert.match(message.text, /\$75\.50/);
  assert.match(message.text, /Maya/);
});

test("the request boundary rejects a reminder without a location", () => {
  const result = deliveryRequestSchema.safeParse({
    kind: "volunteer_reminder",
    to: "lee@example.org",
    volunteer_name: "Lee",
    shift_starts_at: "2026-10-03T09:00:00.000Z"
  });

  assert.equal(result.success, false);
});
