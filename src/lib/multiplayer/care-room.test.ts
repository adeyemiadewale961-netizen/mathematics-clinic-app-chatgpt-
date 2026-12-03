import test from "node:test";
import assert from "node:assert/strict";
import { careRequestIdFromRoom, careRoomId } from "./care-room.ts";

const requestId = "7a0f9e2c-1b43-4c8d-9e21-5a6b7c8d9e10";

test("Customer Care room IDs are deterministic and tied to a UUID request", () => {
  assert.equal(careRoomId(requestId), `care-${requestId}`);
  assert.equal(careRequestIdFromRoom(`care-${requestId}`), requestId);
});

test("ordinary audio rooms are not interpreted as Customer Care rooms", () => {
  assert.equal(careRequestIdFromRoom("math-clinic-audio-class"), null);
});

test("malformed private room identifiers are rejected", () => {
  assert.throws(() => careRoomId("not-a-request"));
  assert.throws(() => careRequestIdFromRoom("care-not-a-request"));
});
