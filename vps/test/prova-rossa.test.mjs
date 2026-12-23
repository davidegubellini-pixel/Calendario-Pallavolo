import test from "node:test";
import assert from "node:assert/strict";
// Prova del deploy automatico: fallisce apposta, viene tolto subito dopo.
test("PROVA: questo test fallisce apposta", () => assert.equal("rosso", "verde"));
