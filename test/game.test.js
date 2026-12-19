import test from "node:test";
import assert from "node:assert/strict";
import {
  areVerticallyStackedSegments,
  buildKeyboardState,
  decodeReplayToken,
  emptyGameState,
  encodeReplayToken,
  findEmptyDraftSlot,
  getDailyAnswers,
  hashString,
  localDateKey,
  normalizeDraft,
  resultEmojiRows,
  resolveReplayAnswer,
  scoreGuess
} from "../public/scripts/game.js";
import { loadSavedState, STORAGE_KEY } from "../public/scripts/state.js";
import { answerPoolForDate, answerPoolForPlay } from "../public/assets/daily-answers.js";
import { answers, all } from "../public/assets/words.js";

test("the curated answer pool starts after December 18 and keeps all guesses valid", () => {
  assert.equal(answerPoolForDate("2026-12-18"), answers);
  const curated = answerPoolForDate("2026-12-19");
  assert.equal(curated.length, answers.length);
  assert.equal(new Set(curated).size, answers.length);
  assert.equal(curated.filter((word, index) => word !== answers[index]).length, 94);
  for (const word of ["bilge", "beget", "sooth"]) assert.equal(curated[answers.indexOf(word)], word);
  for (const word of ["octet", "poesy", "wight", "kicky"]) {
    assert.ok(!curated.includes(word));
    assert.ok(all.includes(word));
  }
  for (const word of ["shoes", "baked", "glued", "fumes"]) assert.ok(curated.includes(word));
  assert.ok(curated.every((word) => all.includes(word)));
  assert.equal(all.length, 12972);
});

test("the second review changes 185 slots from December 20 and preserves the user's keepers", () => {
  const previous = answerPoolForDate("2026-12-19");
  const reviewed = answerPoolForDate("2026-12-20");
  assert.equal(getDailyAnswers("2026-12-19", previous)[0], "etude");
  assert.equal(reviewed.length, previous.length);
  assert.equal(new Set(reviewed).size, reviewed.length);
  assert.equal(reviewed.filter((word, index) => word !== previous[index]).length, 185);
  const keepers = ("tuber mammy smock poofy pilaf peony nippy sepia beget sooth laser scuba flute piano emoji " +
    "pious vicar wench knave bezel ionic inlay epoch tibia tonal").split(" ");
  for (const word of keepers) {
    assert.ok(previous.includes(word), word);
    assert.equal(reviewed[previous.indexOf(word)], word);
  }
  for (const word of ["bilge", "etude", "fugue", "pinot"]) {
    assert.ok(previous.includes(word));
    assert.ok(!reviewed.includes(word));
    assert.ok(all.includes(word));
  }
  assert.ok(reviewed.every((word) => all.includes(word)));
});

test("December 19 game 1 switches from ETUDE only for players without submitted guesses", () => {
  const date = "2026-12-19";
  const original = getDailyAnswers(date, answerPoolForDate(date));
  const started = { ...emptyGameState(), guesses: ["crane"] };
  assert.deepEqual(getDailyAnswers(date, answerPoolForPlay(date, started)), original);
  for (const status of ["won", "lost"]) {
    const finished = { ...started, status, useEtudeReplacement: undefined };
    assert.deepEqual(getDailyAnswers(date, answerPoolForPlay(date, finished)), original);
  }
  const fresh = emptyGameState();
  const revised = getDailyAnswers(date, answerPoolForPlay(date, fresh));
  assert.deepEqual(revised, ["dived", ...original.slice(1)]);
  fresh.guesses.push("crane");
  const reloaded = JSON.parse(JSON.stringify(fresh));
  assert.deepEqual(getDailyAnswers(date, answerPoolForPlay(date, reloaded)), revised);
});

test("localDateKey uses local calendar parts", () => {
  assert.equal(localDateKey(new Date(2026, 10, 4, 23, 59)), "2026-11-04");
});

test("hashString is deterministic", () => {
  assert.equal(hashString("dailo"), hashString("dailo"));
  assert.notEqual(hashString("dailo"), hashString("daily"));
});

test("daily answers are stable, unique, and date-specific", () => {
  const words = ["apple", "baker", "cider", "dream", "eager", "flame", "grape"];
  const first = getDailyAnswers("2026-11-14", words);
  assert.deepEqual(first, getDailyAnswers("2026-11-14", words));
  assert.equal(new Set(first).size, 3);
  assert.notDeepEqual(first, getDailyAnswers("2026-11-15", words));
});

test("scoreGuess handles duplicate letters without overcounting", () => {
  assert.deepEqual(scoreGuess("allee", "apple"), ["correct", "present", "absent", "absent", "correct"]);
  assert.deepEqual(scoreGuess("sassy", "class"), ["present", "present", "absent", "correct", "absent"]);
});

test("keyboard keeps the strongest known state", () => {
  const state = buildKeyboardState(["crane", "cider"], "cider");
  assert.equal(state.c, "correct");
  assert.equal(state.n, "absent");
  assert.equal(state.e, "correct");
});

test("emoji output reflects scored guesses", () => {
  assert.deepEqual(resultEmojiRows(["cider"], "cider"), ["🟩🟩🟩🟩🟩"]);
});

test("replay tokens hide plain guesses while preserving the colored board", () => {
  const token = encodeReplayToken("2026-11-15", 1, ["allee"], "apple");
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.doesNotMatch(token, /allee|2026-11-15/);
  assert.deepEqual(decodeReplayToken(token), {
    date: "2026-11-15",
    gameIndex: 1,
    guesses: ["allee"],
    results: ["21002"]
  });
  assert.equal(decodeReplayToken("not-a-valid-token"), null);
});

test("losing replays reveal their answer, including old links with matching scores", () => {
  const words = ["apple", "baker", "cider"];
  const date = "2026-11-15";
  const answer = getDailyAnswers(date, words)[0];
  const guesses = Array(6).fill("crane");
  const replay = decodeReplayToken(encodeReplayToken(date, 0, guesses, answer));
  assert.equal(replay.answer, answer);
  assert.equal(resolveReplayAnswer(replay, []), answer);
  delete replay.answer;
  assert.equal(resolveReplayAnswer(replay, words), answer);
  assert.equal(resolveReplayAnswer({ ...replay, answer: "zzzzz" }, words), null);
  const won = decodeReplayToken(encodeReplayToken(date, 0, [...guesses.slice(1), answer], answer));
  assert.equal(won.answer, undefined);
  assert.equal(resolveReplayAnswer(won, words), null);
});

test("draft slots support arbitrary-order entry and legacy drafts", () => {
  assert.deepEqual(emptyGameState().draft, ["", "", "", "", ""]);
  assert.deepEqual(normalizeDraft("cr"), ["c", "r", "", "", ""]);
  const slots = normalizeDraft(["c", "", "d", "", "e"]);
  assert.equal(findEmptyDraftSlot(slots, 2), 3);
  assert.equal(findEmptyDraftSlot(slots, 4), 1);
});

test("fold layout activates only for two vertically stacked segments", () => {
  const top = { left: 0, right: 400, top: 0, bottom: 390, width: 400 };
  const bottom = { left: 0, right: 400, top: 410, bottom: 800, width: 400 };
  const right = { left: 420, right: 820, top: 0, bottom: 390, width: 400 };
  assert.equal(areVerticallyStackedSegments([top, bottom]), true);
  assert.equal(areVerticallyStackedSegments([top, right]), false);
  assert.equal(areVerticallyStackedSegments([top]), false);
});

test("release merges both local histories and keeps the furthest progress per puzzle", () => {
  const won = { ...emptyGameState(), status: "won", guesses: ["crane"] };
  const lost = { ...emptyGameState(), status: "lost", guesses: Array(6).fill("cider") };
  const draft = { ...emptyGameState(), draft: ["c", "", "i", "", ""] };
  const previewGame = { ...emptyGameState(), guesses: ["apple"] };
  const original = {
    activeGame: 1,
    days: {
      "2026-11-15": { games: [won, draft] },
      "2026-11-16": { games: [won, emptyGameState(), emptyGameState()] }
    }
  };
  const preview = {
    activeGame: 2,
    days: {
      "2026-11-15": { games: [lost, emptyGameState(), previewGame] },
      "2026-11-17": { games: [previewGame] }
    }
  };
  const data = new Map([
    ["dailo-state-v1", JSON.stringify(original)],
    [STORAGE_KEY, JSON.stringify(preview)]
  ]);
  const storage = { getItem: (key) => data.get(key) ?? null };
  const merged = loadSavedState(storage);
  assert.deepEqual(merged.days["2026-11-15"].games, [won, draft, previewGame]);
  assert.deepEqual(merged.days["2026-11-16"], original.days["2026-11-16"]);
  assert.deepEqual(merged.days["2026-11-17"], preview.days["2026-11-17"]);
  assert.equal(merged.activeGame, 2);

  merged.days["2026-11-15"].games[1] = emptyGameState();
  data.set(STORAGE_KEY, JSON.stringify(merged));
  assert.deepEqual(loadSavedState(storage), merged);
  assert.equal(data.get("dailo-state-v1"), JSON.stringify(original));

  data.set(STORAGE_KEY, "{invalid");
  assert.deepEqual(loadSavedState(storage).days, original.days);
});
