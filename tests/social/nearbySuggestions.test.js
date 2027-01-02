import test from "node:test";
import assert from "node:assert/strict";
import { extractClientIp } from "@imagelyfe/common";
import { compareNearbySuggestions } from "@imagelyfe/social";

const user = (id, overrides = {}) => ({
  id,
  isReal: true,
  checkMark: false,
  distanceKm: null,
  _tier: 3,
  _rankScore: 0,
  _createdAt: 0,
  ...overrides,
});

const order = (list) => [...list].sort(compareNearbySuggestions).map((u) => u.id);

test("nearby real users rank above far verified or popular ones", () => {
  assert.deepEqual(
    order([
      user("unknown", { checkMark: true, _rankScore: 900 }),
      user("far", { _tier: 2, distanceKm: 1100, checkMark: true, _rankScore: 500 }),
      user("virtualNear", { isReal: false, _tier: 0, distanceKm: 1 }),
      user("sameCity", { _tier: 1 }),
      user("near", { _tier: 0, distanceKm: 12 }),
      user("nearest", { _tier: 0, distanceKm: 3 }),
    ]),
    ["nearest", "near", "sameCity", "far", "unknown", "virtualNear"]
  );
});

test("client IP comes from the forwarded chain before the proxy's cf-connecting-ip", () => {
  const headers = {
    "cf-connecting-ip": "76.76.21.21",
    "x-forwarded-for": "113.161.1.1, 76.76.21.21",
  };
  assert.equal(extractClientIp({ headers }), "113.161.1.1");
  assert.equal(
    extractClientIp({ headers: { ...headers, "x-vercel-forwarded-for": "14.161.2.2" } }),
    "14.161.2.2"
  );
  assert.equal(extractClientIp({ headers: { "cf-connecting-ip": "1.53.3.3" } }), "1.53.3.3");
});
