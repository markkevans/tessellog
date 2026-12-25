import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { describeCosigners, generateCosignerKey, parsePolicy, policySatisfied, quorumWitnesses, type Policy } from "../src/index.js";
import { ALGORITHM_COSIGNATURE_V1, vkeyFor } from "./fixtures/ed25519-speccheck.js";
import { ENOCH_VKEY, PETER_VKEY } from "./fixtures/keys.js";
import { keyOf, POLICY_WITNESSES as W, type PolicyWitnessId } from "./fixtures/witnesses.js";

const specExample = [
  `log ${PETER_VKEY} https://log.example/`,
  `witness X1 ${W.x1.vkey} https://x1.example/`,
  `witness X2 ${W.x2.vkey}`,
  `witness X3 ${W.x3.vkey}`,
  "group X-witnesses 2 X1 X2 X3",
  `witness Y1 ${W.y1.vkey}`,
  `witness Y2 ${W.y2.vkey}`,
  `witness Y3 ${W.y3.vkey}`,
  "group Y-witnesses any Y1 Y2 Y3",
  "group X-and-Y all X-witnesses Y-witnesses",
  "quorum X-and-Y",
].join("\n");

const parsed = (text: string): Policy => {
  const result = parsePolicy(text);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const cosignedBy = (...ids: readonly PolicyWitnessId[]) => ids.map(keyOf);

describe("parsing a tlog-policy file", () => {
  it("reads the logs and witnesses, keeping optional URLs", () => {
    const policy = parsed(specExample);
    expect(policy.logs.map(({ verifier, url }) => ({ name: verifier.name, url }))).toEqual([
      { name: "PeterNeumann", url: "https://log.example/" },
    ]);
    expect(policy.witnesses.map(({ name, url }) => ({ name, url }))).toEqual([
      { name: "X1", url: "https://x1.example/" },
      { name: "X2", url: undefined },
      { name: "X3", url: undefined },
      { name: "Y1", url: undefined },
      { name: "Y2", url: undefined },
      { name: "Y3", url: undefined },
    ]);
  });

  it("ignores blank lines, comment lines and tab separators", () => {
    const policy = parsed(`# a comment\n\n  \t# indented comment\nwitness\tX1\t${W.x1.vkey}\nquorum X1\n`);
    expect(policySatisfied(policy, cosignedBy("x1"))).toBe(true);
  });

  it("reads indented lines, runs of whitespace between fields and comments with no space after the #", () => {
    const policy = parsed(`#comment\n  witness  \t X1   ${W.x1.vkey}  \n\tquorum X1`);
    expect(policySatisfied(policy, cosignedBy("x1"))).toBe(true);
  });

  it("reads several logs with different keys", () => {
    const policy = parsed(`log ${PETER_VKEY}\nlog ${ENOCH_VKEY}\nquorum none`);
    expect(policy.logs.map(({ verifier }) => verifier.name)).toEqual(["PeterNeumann", "EnochRoot"]);
  });

  it("treats a witness key under another name and key ID as a duplicate, as the spec requires", () => {
    const publicKey = Buffer.from(W.x1.vkey.split("+")[2] ?? "", "base64").subarray(1);
    const renamed = vkeyFor({ name: "elsewhere.example/w", algorithm: ALGORITHM_COSIGNATURE_V1, publicKey });
    expect(parsePolicy(`witness X1 ${W.x1.vkey}\nwitness X9 ${renamed}\nquorum X1`)).toEqual({
      ok: false,
      error: "witness X9 duplicates the key of another witness",
    });
  });
});

describe("refusing witnesses that quorum rules can't tell apart", () => {
  const cosignerFrom = (label: string): string => {
    const keys = generateCosignerKey({ name: "witness.example", algorithm: "ed25519", seed: new Uint8Array(createHash("sha256").update(label).digest()) });
    if (!keys.ok) throw new Error(keys.error);
    return keys.value.verifierKey;
  };

  it("refuses a second witness whose different key shares the first's name and 32-bit key ID", () => {
    const honest = cosignerFrom("seed-163716");
    const colliding = cosignerFrom("seed-184117");
    expect([honest.split("+").slice(0, 2), colliding.split("+").slice(0, 2), honest === colliding]).toEqual([
      ["witness.example", "fc214f96"],
      ["witness.example", "fc214f96"],
      false,
    ]);
    expect(parsePolicy(`witness honest ${honest}\nwitness evil ${colliding}\ngroup both all honest evil\nquorum both`)).toEqual({
      ok: false,
      error: "witness evil has the same key name and key ID as another witness, so their cosignatures can't be told apart",
    });
  });
});

describe("choosing the witnesses a quorum needs, as Tessera's NewWitnessGroupFromPolicy does", () => {
  const namesFor = (text: string): readonly string[] => quorumWitnesses(parsed(text)).map(({ name }) => name);

  it.each<[string, string, readonly string[]]>([
    ["quorum none", `witness X1 ${W.x1.vkey}\nquorum none`, []],
    ["a single witness quorum", `witness X1 ${W.x1.vkey}\nwitness X2 ${W.x2.vkey}\nquorum X2`, ["X2"]],
    [
      "nested groups",
      `witness X1 ${W.x1.vkey}\nwitness X2 ${W.x2.vkey}\nwitness Y1 ${W.y1.vkey}\nwitness Y2 ${W.y2.vkey}\ngroup X any X1 X2\ngroup XY all X Y1\nquorum XY`,
      ["X1", "X2", "Y1"],
    ],
    [
      "a witness in two groups",
      `witness X1 ${W.x1.vkey}\nwitness X2 ${W.x2.vkey}\ngroup A any X1 X2\ngroup B any X1\ngroup AB all A B\nquorum AB`,
      ["X1", "X2"],
    ],
  ])("leaves out witnesses outside %s", (_, text, names) => {
    expect(namesFor(text)).toEqual(names);
  });
});

describe("evaluating a witness quorum", () => {
  it.each<[string, readonly PolicyWitnessId[], boolean]>([
    ["two X witnesses and one Y witness", ["x1", "x2", "y3"], true],
    ["every witness", ["x1", "x2", "x3", "y1", "y2", "y3"], true],
    ["one X witness and two Y witnesses", ["x1", "y1", "y2"], false],
    ["only X witnesses", ["x1", "x2", "x3"], false],
    ["no witnesses", [], false],
  ])("decides the spec example's quorum given %s", (_, ids, satisfied) => {
    expect(policySatisfied(parsed(specExample), cosignedBy(...ids))).toBe(satisfied);
  });

  it("is always satisfied by quorum none", () => {
    expect(policySatisfied(parsed("quorum none"), [])).toBe(true);
  });

  it("requires the named witness when the quorum is a single witness", () => {
    const policy = parsed(`witness X1 ${W.x1.vkey}\nwitness X2 ${W.x2.vkey}\nquorum X1`);
    expect(policySatisfied(policy, cosignedBy("x2"))).toBe(false);
    expect(policySatisfied(policy, cosignedBy("x1"))).toBe(true);
  });

  it("ignores cosignatures from keys outside the policy", () => {
    const policy = parsed(`witness X1 ${W.x1.vkey}\nquorum X1`);
    expect(policySatisfied(policy, [{ name: "x1.example/w", keyId: 0 }])).toBe(false);
  });
});

describe("reserving every policy keyword as a name, as Tessera does", () => {
  it.each(["log", "witness", "group", "quorum", "any"])("refuses %s as a witness or group name", (name) => {
    expect(parsePolicy(`witness ${name} ${W.x1.vkey}\nquorum none`)).toEqual({ ok: false, error: `name "${name}" is reserved` });
    expect(parsePolicy(`witness X1 ${W.x1.vkey}\ngroup ${name} any X1\nquorum X1`)).toEqual({
      ok: false,
      error: `name "${name}" is reserved`,
    });
  });
});

describe("rejecting invalid policies", () => {
  it.each<[string, string, string]>([
    ["no quorum", `witness X1 ${W.x1.vkey}`, "policy must define a quorum"],
    ["two quorums", `witness X1 ${W.x1.vkey}\nquorum X1\nquorum none`, "policy defines more than one quorum"],
    ["a quorum naming nothing defined", "quorum X1", 'quorum refers to undefined name "X1"'],
    [
      "a group naming a later witness",
      `group G any X1\nwitness X1 ${W.x1.vkey}\nquorum G`,
      'group G refers to undefined name "X1"',
    ],
    [
      "a member listed twice",
      `witness X1 ${W.x1.vkey}\ngroup G any X1 X1\nquorum G`,
      'group G lists "X1" more than once',
    ],
    ["a zero threshold", `witness X1 ${W.x1.vkey}\ngroup G 0 X1\nquorum G`, "group G threshold must be between 1 and 1"],
    [
      "a threshold above the member count",
      `witness X1 ${W.x1.vkey}\ngroup G 2 X1\nquorum G`,
      "group G threshold must be between 1 and 1",
    ],
    ["a non-decimal threshold", `witness X1 ${W.x1.vkey}\ngroup G two X1\nquorum G`, "group G threshold must be between 1 and 1"],
    ["a group with no members", "group G any\nquorum none", "group G must list at least one member"],
    ["an unknown keyword", "mirror M\nquorum none", 'unknown keyword "mirror"'],
    ...["valueOf", "toString", "constructor", "__proto__", "hasOwnProperty"].map(
      (keyword): [string, string, string] => [`a keyword named like an object property, ${keyword}`, `${keyword}\nquorum none`, `unknown keyword "${keyword}"`],
    ),
    [
      "a name defined twice",
      `witness X1 ${W.x1.vkey}\nwitness X1 ${W.x2.vkey}\nquorum X1`,
      'name "X1" is defined more than once',
    ],
    [
      "the same witness key twice",
      `witness X1 ${W.x1.vkey}\nwitness X9 ${W.x1.vkey}\nquorum X1`,
      "witness X9 duplicates the key of another witness",
    ],
    ["the same log key twice", `log ${PETER_VKEY}\nlog ${PETER_VKEY}\nquorum none`, "log PeterNeumann is listed more than once"],
    ["a witness key that is not a cosignature key", `witness X1 ${PETER_VKEY}\nquorum X1`, "witness X1: PeterNeumann is not an Ed25519 (0x04) or ML-DSA-44 (0x06) cosignature key"],
    ["a log key that is not an Ed25519 key", `log ${W.x1.vkey}\nquorum none`, "log: unsupported key encoding for x1.example/w"],
    ["a reserved name", `witness none ${W.x1.vkey}\nquorum none`, 'name "none" is reserved'],
    ["a group with a reserved name", `witness X1 ${W.x1.vkey}\ngroup all any X1\nquorum X1`, 'name "all" is reserved'],
    [
      "a group reusing a witness's name",
      `witness X1 ${W.x1.vkey}\ngroup X1 any X1\nquorum X1`,
      'name "X1" is defined more than once',
    ],
    ["a control character", `witness X1 ${W.x1.vkey}\r\nquorum X1`, "policy contains a control character"],
    ["a witness line with too many fields", `witness X1 ${W.x1.vkey} https://x/ extra\nquorum X1`, "witness line must be: witness <name> <vkey> [<url>]"],
    ["a log line with no key", "log\nquorum none", "log line must be: log <vkey> [<url>]"],
    ["a quorum line with extra fields", "quorum none extra", "quorum line must be: quorum <name>"],
    ["a quorum line with no name", "quorum", "quorum line must be: quorum <name>"],
    ["a witness line with no key", "witness X1\nquorum none", "witness line must be: witness <name> <vkey> [<url>]"],
    ["a log line with too many fields", `log ${PETER_VKEY} https://log.example/ extra\nquorum none`, "log line must be: log <vkey> [<url>]"],
    [
      "a threshold with letters before its digits",
      `witness X1 ${W.x1.vkey}\nwitness X2 ${W.x2.vkey}\ngroup G x2 X1 X2\nquorum G`,
      "group G threshold must be between 1 and 2",
    ],
    [
      "a threshold with letters after its digits",
      `witness X1 ${W.x1.vkey}\nwitness X2 ${W.x2.vkey}\ngroup G 2x X1 X2\nquorum G`,
      "group G threshold must be between 1 and 2",
    ],
  ])("rejects %s", (_, text, error) => {
    expect(parsePolicy(text)).toEqual({ ok: false, error });
  });
});

describe("describing who cosigned a checkpoint", () => {
  it("lists the cosigners by name", () => {
    expect(describeCosigners(cosignedBy("x1", "y2"))).toBe(`cosigned by ${keyOf("x1").name}, ${keyOf("y2").name}`);
  });

  it("says when no witness cosigned", () => {
    expect(describeCosigners([])).toBe("cosigned by no witnesses");
  });
});
