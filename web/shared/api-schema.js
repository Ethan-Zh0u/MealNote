import {
  array,
  check,
  looseObject,
  maxLength,
  maxSize,
  number,
  object,
  optional,
  pipe,
  picklist,
  safeParse,
  string,
  unknown,
} from 'valibot';
import { validCalendarDay } from './journal-date.js';

export const MAX_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

export function validRequestTimestamp(value, now = Date.now()) {
  if (value == null) return now;
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= now + MAX_CLOCK_SKEW_MS
    ? value : null;
}

const image = pipe(
  string(),
  maxLength(1_900_000),
  check(value => /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)),
);

const username = pipe(string(), maxLength(40));
const password = pipe(string(), maxLength(128));
const timestamp = optional(number());

export const authRequestSchema = looseObject({
  username,
  password,
  invite: optional(string()),
});

export const recordPutSchema = pipe(
  looseObject({
    record: looseObject({ day: string() }),
    updatedAt: timestamp,
  }),
  check(input => validCalendarDay(input.record.day)),
);

export const recordDeleteSchema = object({
  deletedAt: timestamp,
});

export const settingPutSchema = looseObject({
  value: unknown(),
  updatedAt: timestamp,
});

export const estimateRequestSchema = pipe(
  looseObject({
    kind: picklist(['food', 'drink', 'both']),
    note: optional(pipe(string(), maxLength(2400))),
    photo: optional(image),
    photos: optional(pipe(array(image), maxSize(4))),
    source: optional(picklist(['camera', 'label', 'photo', 'receipt', 'text'])),
  }),
  check(input => Boolean(input.note?.trim() || input.photo || input.photos?.length)),
);

const fact = looseObject({
  id: pipe(string(), maxLength(100)),
  text: pipe(string(), maxLength(950)),
});

const turn = looseObject({
  question: pipe(string(), maxLength(600)),
  answer: pipe(string(), maxLength(2400)),
});

export const askRequestSchema = pipe(
  looseObject({
    question: pipe(string(), maxLength(600)),
    facts: pipe(array(fact), maxSize(25)),
    history: optional(pipe(array(turn), maxSize(4))),
    skill: optional(pipe(string(), maxLength(3800))),
    scope: optional(picklist(['meal', 'day'])),
  }),
  check(input => Boolean(input.question.trim())),
);

export const reminderPutSchema = looseObject({
  date: string(),
  subscription: looseObject({
    endpoint: string(),
    keys: looseObject({ p256dh: string(), auth: string() }),
  }),
});

export function parseBody(schema, input) {
  const result = safeParse(schema, input);
  return result.success ? result.output : null;
}

export function parseRecordDeleteBody(input) {
  const value = input === undefined ? {} : input;
  return value && typeof value === 'object' && !Array.isArray(value)
    ? parseBody(recordDeleteSchema, value)
    : null;
}
