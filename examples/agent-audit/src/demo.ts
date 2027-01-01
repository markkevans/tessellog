import type Anthropic from "@anthropic-ai/sdk";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAppender } from "@tessellog/appender";
import { createHttpFetcher, createLogClient, type LogClientOptions } from "@tessellog/client";
import { createTlogProofMaker } from "@tessellog/client/experimental";
import {
  cosignatureVerifierKeyFrom,
  generateNoteKey,
  parseCosignerKey,
  parsePolicy,
  parseSignerKey,
  parseVerifierKey,
  type Policy,
  type Result,
} from "@tessellog/core";
import { openPosixDriver } from "@tessellog/driver-posix";
import { createLogHandler } from "@tessellog/http";
import { serveNode } from "@tessellog/http/node";
import { createMemoryWitnessStore, createWitness } from "@tessellog/witness";
import { createAuditRecorder } from "@tessellog/audit-trail";
import {
  auditEvidence,
  EvidenceBundleSchema,
  exportSession,
  type AuditVerdict,
  type EvidenceBundle,
} from "@tessellog/audit-trail/experimental";
import { createFileEvidenceStore } from "@tessellog/audit-trail/node";
import { createSupportAgent, type Order, type Refund } from "./strands-agent.js";

export type DemoAudit = { readonly scenario: string; readonly verdict: AuditVerdict };

export type DemoResult = {
  readonly refunds: readonly Refund[];
  readonly audits: readonly DemoAudit[];
  readonly afterForgetting: { readonly export: Result<string>; readonly logSize: bigint };
};

const LOG_ORIGIN = "audit.example/agents";
const SESSION = "refund-1042";
const HOST = "127.0.0.1";
const ORDERS: ReadonlyMap<string, Order> = new Map([
  ["1042", { id: "1042", status: "delivered", amount: 49.99, currency: "EUR" }],
]);

const valueOf = <T>(result: Result<T>): T => {
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.value;
};

const newKeys = (name: string) => valueOf(generateNoteKey({ name }));

const policyOf = (text: string): Policy => valueOf(parsePolicy(text));

const editBundle = (evidence: string, edit: (bundle: EvidenceBundle) => EvidenceBundle): string =>
  JSON.stringify(edit(EvidenceBundleSchema.parse(JSON.parse(evidence))));

const CUSTOMER_MESSAGE = "Order 1042 arrived broken. Can I get a refund?";

export const runDemo = async ({
  root,
  claude,
  origin = LOG_ORIGIN,
  print = () => undefined,
}: {
  readonly root: string;
  readonly claude: Anthropic;
  readonly origin?: string;
  readonly print?: (line: string) => void;
}): Promise<DemoResult> => {
  const logKeys = newKeys(origin);
  const agentKeys = newKeys("support-agent");
  const witnessKeys = newKeys("witness.example/w1");
  const otherWitnessKeys = newKeys("witness.example/w2");
  const logVerifier = valueOf(parseVerifierKey(logKeys.verifierKey));

  let releaseAll = async (): Promise<void> => undefined;
  const releasing = <R>(resource: R, release: (resource: R) => Promise<void>): R => {
    const releaseEarlier = releaseAll;
    releaseAll = async () => {
      await release(resource);
      await releaseEarlier();
    };
    return resource;
  };

  try {
    const witness = releasing(
      await serveNode({
        handler: createWitness({
          cosigners: [valueOf(parseCosignerKey(witnessKeys.signerKey))],
          logs: [{ origin, verifiers: [logVerifier] }],
          store: createMemoryWitnessStore(),
        }).handle,
        port: 0,
        host: HOST,
        onError: console.error,
      }),
      (server) => server.close(),
    );
    const witnessVkey = valueOf(cosignatureVerifierKeyFrom(witnessKeys.verifierKey));
    const witnessPolicy = policyOf(`witness W1 ${witnessVkey} ${witness.url}\nquorum W1\n`);
    print(`witness listening at ${witness.url}`);

    const driver = releasing(await openPosixDriver({ root: join(root, "log") }), (opened) => opened.close());
    const appender = releasing(
      createAppender({
        driver,
        signer: valueOf(parseSignerKey(logKeys.signerKey)),
        checkpointInterval: 50,
        witnessing: { policy: witnessPolicy },
      }),
      (created) => created.shutdown(),
    );
    const log = releasing(
      await serveNode({ handler: createLogHandler({ appender }), port: 0, host: HOST, onError: console.error }),
      (server) => server.close(),
    );
    print(`log ${origin} served at ${log.url}`);

    const store = createFileEvidenceStore({ root: join(root, "evidence") });
    const recorder = createAuditRecorder({
      appender,
      store,
      signer: valueOf(parseSignerKey(agentKeys.signerKey)),
    });
    const session = await recorder.startSession(SESSION);
    const support = createSupportAgent({
      client: claude,
      session: {
        record: async (kind, content) => {
          const recorded = await session.record(kind, content);
          print(`  recorded ${kind} as event ${recorded.sequence} (log index ${recorded.index})`);
          return recorded;
        },
      },
      orders: ORDERS,
      approve: async (refund) => {
        print(`  a person approves the refund of ${refund.amount} ${refund.currency} for order ${refund.orderId}`);
        return { approver: "ops-lead@shop.example", approved: true };
      },
    });
    print(`customer: ${CUSTOMER_MESSAGE}`);
    await support.handle(CUSTOMER_MESSAGE);
    const refunds = support.refunds();
    print(`agent finished session ${SESSION}: ${refunds.length} refund(s) issued`);
    const closing = await session.close();
    print(`  closed the session with event ${closing.sequence} (log index ${closing.index})`);

    await appender.awaitPublication(closing.index);

    const clientOptions: LogClientOptions = {
      fetcher: createHttpFetcher({ baseUrl: log.url }),
      origin,
      logVerifier,
      witnessPolicy,
    };
    const client = createLogClient(clientOptions);
    const proofs = createTlogProofMaker(clientOptions);
    const evidence = valueOf(await exportSession({ store, proofs, session: SESSION }));
    const evidenceFile = join(root, `${SESSION}.evidence.json`);
    await writeFile(evidenceFile, evidence);
    await writeFile(join(root, "log.pub"), `${logKeys.verifierKey}\n`);
    await writeFile(join(root, "support-agent.pub"), `${agentKeys.verifierKey}\n`);
    await writeFile(join(root, "witnesses.policy"), `witness W1 ${witnessVkey}\nquorum W1\n`);
    print(`exported ${closing.sequence + 1} events to ${evidenceFile}`);
    print(
      `verify it yourself: pnpm --filter @tessellog/example-agent-audit agent-audit verify ${evidenceFile} --log-key "$(cat ${join(root, "log.pub")})" ` +
        `--agent-key "$(cat ${join(root, "support-agent.pub")})" --policy ${join(root, "witnesses.policy")}`,
    );

    const agentVerifier = valueOf(parseVerifierKey(agentKeys.verifierKey));
    const audit = async (scenario: string, bundle: string, policy: Policy = witnessPolicy): Promise<DemoAudit> => {
      const report = await auditEvidence({ evidence: bundle, logVerifier, actorVerifiers: [agentVerifier], witnessPolicy: policy, requireClosed: true });
      print(`audit of ${scenario}: ${report.message}`);
      return { scenario, verdict: report.verdict };
    };
    const otherWitnessVkey = valueOf(cosignatureVerifierKeyFrom(otherWitnessKeys.verifierKey));
    const audits = [
      await audit("the exported evidence", evidence),
      await audit("a record edited after the fact", evidence.replace("Order 1042 arrived broken", "Order 1043 arrived broken")),
      await audit(
        "an event left out of the evidence",
        editBundle(evidence, (bundle) => ({ ...bundle, events: bundle.events.filter((_, position) => position !== 1) })),
      ),
      await audit(
        "the last events left off the end",
        editBundle(evidence, (bundle) => ({ ...bundle, events: bundle.events.slice(0, -2) })),
      ),
      await audit(
        "a policy that also requires a witness who never saw the log",
        evidence,
        policyOf(`witness W1 ${witnessVkey}\nwitness W2 ${otherWitnessVkey}\ngroup BOTH all W1 W2\nquorum BOTH\n`),
      ),
    ];

    await store.forget(SESSION);
    const afterExport = await exportSession({ store, proofs, session: SESSION });
    const latest = valueOf(await client.latestCheckpoint());
    print(`after forgetting ${SESSION}, the log still holds ${latest.checkpoint.size} commitments`);
    return {
      refunds,
      audits,
      afterForgetting: { export: afterExport, logSize: latest.checkpoint.size },
    };
  } finally {
    await releaseAll();
  }
};
