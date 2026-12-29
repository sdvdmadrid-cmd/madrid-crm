import { randomBytes } from "node:crypto";

const LOWER = "abcdefghjkmnpqrstuvwxyz";
const UPPER = "ABCDEFGHJKMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SPECIAL = "!@#$%&*-+=?";
const ALL_CHARS = LOWER + UPPER + DIGITS + SPECIAL;

function pickChar(pool) {
  const byte = randomBytes(1)[0];
  return pool[byte % pool.length];
}

function shuffle(values) {
  const arr = [...values];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = randomBytes(1)[0] % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.join("");
}

/** Meets FieldBase login rules: 12+ chars, upper, lower, digit, special. */
export function generatePayrollWorkerPassword() {
  const required = [pickChar(LOWER), pickChar(UPPER), pickChar(DIGITS), pickChar(SPECIAL)];
  const extra = [];
  for (let i = 0; i < 12; i += 1) {
    extra.push(pickChar(ALL_CHARS));
  }
  return shuffle([...required, ...extra]);
}