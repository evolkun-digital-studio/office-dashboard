/**
 * Unit tests for the automatic "firstname.evolkun" login IDs.
 *   npm run test:unit
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { LOGIN_ID_PATTERN } from "../lib/constants";
import {
  cleanNamePart,
  evolkunIdProblem,
  loginIdCandidates,
  MAX_NAME_PART,
  memberLoginId,
  nameParts,
  pickLoginId,
} from "../lib/loginId";

const takenSet = (...ids: string[]) => {
  const set = new Set(ids);
  return (id: string) => set.has(id);
};

describe("cleaning names", () => {
  test("lowercase, a–z and 0–9 only", () => {
    assert.equal(cleanNamePart("Rahul"), "rahul");
    assert.equal(cleanNamePart("O'Brien-Smith"), "obriensmith");
    assert.equal(cleanNamePart("Anne_Marie.2"), "annemarie2");
  });

  test("accents become plain ASCII", () => {
    assert.equal(cleanNamePart("José"), "jose");
    assert.equal(cleanNamePart("Zoë"), "zoe");
    assert.equal(cleanNamePart("Ñandú"), "nandu");
    assert.equal(cleanNamePart("Łukasz"), "lukasz");
    assert.equal(cleanNamePart("Søren"), "soren");
    assert.equal(cleanNamePart("Strauß"), "strauss");
    assert.equal(cleanNamePart("Ægir"), "aegir");
  });

  test("spaces: first and last word, extra whitespace ignored", () => {
    assert.deepEqual(nameParts("  Rahul   Kumar  Koli "), { first: "rahul", last: "koli" });
    assert.deepEqual(nameParts("Aarav"), { first: "aarav", last: "" });
    assert.deepEqual(nameParts("\tPriya\nSharma"), { first: "priya", last: "sharma" });
    assert.deepEqual(nameParts("   "), { first: "", last: "" });
  });
});

describe("candidates", () => {
  test("firstname.evolkun first", () => {
    assert.equal(loginIdCandidates("Rahul Koli")[0], "rahul.evolkun");
    assert.equal(loginIdCandidates("Aarav Mehta")[0], "aarav.evolkun");
    assert.equal(loginIdCandidates("José García")[0], "jose.evolkun");
  });

  test("order: initial, full last name, then numbers", () => {
    assert.deepEqual(loginIdCandidates("Rahul Koli", 4), [
      "rahul.evolkun",
      "rahulk.evolkun",
      "rahulkoli.evolkun",
      "rahul2.evolkun",
      "rahul3.evolkun",
      "rahul4.evolkun",
    ]);
  });

  test("single name: straight to numbers", () => {
    assert.deepEqual(loginIdCandidates("Aarav", 3), ["aarav.evolkun", "aarav2.evolkun", "aarav3.evolkun"]);
  });

  test("too short or non-Latin: no candidates (fallback)", () => {
    assert.deepEqual(loginIdCandidates("J Smith"), []);
    assert.deepEqual(loginIdCandidates("राहुल कोली"), []);
    assert.deepEqual(loginIdCandidates("李明"), []);
    assert.deepEqual(loginIdCandidates(""), []);
  });

  test("length: always matches LOGIN_ID_PATTERN (max 32), long names trimmed", () => {
    const long = "Bartholomewmaximilianalexander Wolfeschlegelsteinhausenbergerdorff";
    const all = loginIdCandidates(long);
    assert.ok(all.length > 3);
    for (const id of all) {
      assert.ok(id.length <= 32, `${id} is ${id.length} chars`);
      assert.match(id, LOGIN_ID_PATTERN);
      assert.ok(id.endsWith(".evolkun"));
    }
    assert.equal(all[0], `${"bartholomewmaximilianalexander".slice(0, MAX_NAME_PART)}.evolkun`);
    // The number still fits after trimming.
    assert.ok(all.includes(`${"bartholomewmaximilianalexander".slice(0, MAX_NAME_PART - 2)}42.evolkun`));
    // No duplicates even when trimming makes "first+initial" equal "first".
    assert.equal(new Set(all).size, all.length);
  });
});

describe("picking a free one (duplicates)", () => {
  test("free first name", async () => {
    const pick = await pickLoginId("Rahul Koli", takenSet());
    assert.deepEqual(pick, { loginId: "rahul.evolkun", preferred: "rahul.evolkun", fallback: false });
  });

  test("taken → initial → full last name → numbers", async () => {
    assert.equal((await pickLoginId("Rahul Koli", takenSet("rahul.evolkun"))).loginId, "rahulk.evolkun");
    assert.equal((await pickLoginId("Rahul Koli", takenSet("rahul.evolkun", "rahulk.evolkun"))).loginId, "rahulkoli.evolkun");
    const pick = await pickLoginId("Rahul Koli", takenSet("rahul.evolkun", "rahulk.evolkun", "rahulkoli.evolkun", "rahul2.evolkun"));
    assert.equal(pick.loginId, "rahul3.evolkun");
    assert.equal(pick.preferred, "rahul.evolkun");
  });

  test("async isTaken works", async () => {
    const pick = await pickLoginId("Aarav Mehta", async (id) => id === "aarav.evolkun");
    assert.equal(pick.loginId, "aaravm.evolkun");
  });

  test("unusable name → member1234.evolkun, flagged as fallback", async () => {
    const pick = await pickLoginId("李明", takenSet(), { random: () => 0.4821 });
    assert.deepEqual(pick, { loginId: "member4821.evolkun", preferred: "member4821.evolkun", fallback: true });
    assert.match(pick.loginId, LOGIN_ID_PATTERN);
  });

  test("fallback retries when the random ID is taken", async () => {
    const seq = [0.1111, 0.2222];
    const pick = await pickLoginId("X", takenSet("member1111.evolkun"), { random: () => seq.shift() ?? 0 });
    assert.equal(pick.loginId, "member2222.evolkun");
  });

  test("everything taken → member fallback, then an error", async () => {
    const pick = await pickLoginId("Aarav", (id) => id.startsWith("aarav"), { maxNumber: 3, random: () => 0.5 });
    assert.equal(pick.loginId, "member5000.evolkun");
    assert.equal(pick.fallback, false);
    await assert.rejects(pickLoginId("Aarav", () => true, { maxNumber: 3, maxFallbackTries: 3 }));
  });

  test("memberLoginId pads to 4 digits", () => {
    assert.equal(memberLoginId(() => 0.0007), "member0007.evolkun");
    assert.equal(memberLoginId(() => 0.99999), "member9999.evolkun");
  });
});

describe("admin overrides", () => {
  test("must end with .evolkun and match the pattern", () => {
    assert.equal(evolkunIdProblem("rahul.evolkun"), null);
    assert.equal(evolkunIdProblem("Rahul.K.evolkun"), null); // case-insensitive, dots allowed
    assert.ok(evolkunIdProblem("rahul"));
    assert.ok(evolkunIdProblem("rahul.office"));
    assert.ok(evolkunIdProblem(".evolkun"));
    assert.ok(evolkunIdProblem("-rahul.evolkun"));
    assert.ok(evolkunIdProblem("ra hul.evolkun"));
    assert.ok(evolkunIdProblem(`${"a".repeat(MAX_NAME_PART + 1)}.evolkun`));
    assert.equal(evolkunIdProblem(`${"a".repeat(MAX_NAME_PART)}.evolkun`), null);
  });
});
