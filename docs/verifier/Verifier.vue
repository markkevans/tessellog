<script setup lang="ts">
import { messageOf } from "@tessellog/core/internal";
import { ref } from "vue";
import { checkEvidence, checkProof, type Outcome } from "./check.js";

const mode = ref<"proof" | "evidence">("proof");
const logKey = ref("");
const policy = ref("");
const origin = ref("");
const proofFile = ref<File | undefined>();
const entryFile = ref<File | undefined>();
const leafHash = ref("");
const evidenceFile = ref<File | undefined>();
const actorKeys = ref("");
const requireClosed = ref(false);
const outcome = ref<Outcome | undefined>();
const checking = ref(false);

const fileFrom = (event: Event): File | undefined =>
  event.target instanceof HTMLInputElement ? event.target.files?.[0] : undefined;

const bytesOf = async (file: File | undefined): Promise<Uint8Array | undefined> =>
  file === undefined ? undefined : new Uint8Array(await file.arrayBuffer());

const run = async (): Promise<Outcome> =>
  mode.value === "proof"
    ? checkProof({
        proof: await bytesOf(proofFile.value),
        logKey: logKey.value,
        entry: await bytesOf(entryFile.value),
        leafHash: leafHash.value,
        policy: policy.value,
        origin: origin.value,
      })
    : checkEvidence({
        evidence: await evidenceFile.value?.text(),
        logKey: logKey.value,
        actorKeys: actorKeys.value,
        requireClosed: requireClosed.value,
        policy: policy.value,
        origin: origin.value,
      });

const check = (): void => {
  checking.value = true;
  run()
    .then((result) => {
      outcome.value = result;
    })
    .catch((error: unknown) => {
      outcome.value = { verdict: "cannot-check", lines: [`cannot check: ${messageOf(error)}`] };
    })
    .finally(() => {
      checking.value = false;
    });
};
</script>

<template>
  <form class="verifier" @submit.prevent="check">
    <fieldset class="modes">
      <label><input v-model="mode" type="radio" value="proof" /> An offline proof (<code>.tlog-proof</code>)</label>
      <label><input v-model="mode" type="radio" value="evidence" /> Audit trail evidence (<code>.json</code>)</label>
    </fieldset>

    <template v-if="mode === 'proof'">
      <label>Proof file <input type="file" @change="proofFile = fileFrom($event)" /></label>
      <label>The entry it proves <input type="file" @change="entryFile = fileFrom($event)" /></label>
      <label>or its leaf hash (64 hex digits) <input v-model="leafHash" type="text" spellcheck="false" /></label>
    </template>
    <template v-else>
      <label>Evidence file <input type="file" @change="evidenceFile = fileFrom($event)" /></label>
      <label>Actor verifier keys, one per line <textarea v-model="actorKeys" rows="3" spellcheck="false" /></label>
      <label class="inline"><input v-model="requireClosed" type="checkbox" /> Require the session's closing event</label>
    </template>

    <label>Log verifier key <input v-model="logKey" type="text" spellcheck="false" placeholder="example.com/log+ad4f9245+AU4n…" /></label>
    <label>Witness policy (optional) <textarea v-model="policy" rows="3" spellcheck="false" /></label>
    <label>Log name, if it differs from the key's name (optional) <input v-model="origin" type="text" spellcheck="false" /></label>

    <button type="submit" :disabled="checking">{{ checking ? "Checking…" : "Check" }}</button>

    <div v-if="outcome" :class="['outcome', outcome.verdict]" role="status">
      <p v-for="line in outcome.lines" :key="line">{{ line }}</p>
    </div>
  </form>
</template>

<style scoped>
.verifier { display: grid; gap: 12px; margin-top: 16px; }
.verifier label { display: grid; gap: 4px; font-weight: 500; }
.verifier label.inline, .modes label { display: flex; gap: 8px; align-items: center; font-weight: 400; }
.modes { border: 0; padding: 0; display: grid; gap: 6px; }
.verifier input[type="text"], .verifier textarea {
  font-family: var(--vp-font-family-mono); font-size: 13px; padding: 6px 8px;
  border: 1px solid var(--vp-c-divider); border-radius: 6px; background: var(--vp-c-bg-soft);
}
.verifier button {
  justify-self: start; padding: 6px 18px; border-radius: 6px; font-weight: 600;
  background: var(--vp-c-brand-1); color: var(--vp-c-white);
}
.verifier button:disabled { opacity: 0.6; }
.outcome { border-left: 4px solid var(--vp-c-divider); padding: 4px 12px; border-radius: 4px; background: var(--vp-c-bg-soft); }
.outcome p { margin: 6px 0; font-family: var(--vp-font-family-mono); font-size: 13px; overflow-wrap: anywhere; }
.outcome.verified { border-color: var(--vp-c-green-1); }
.outcome.failed { border-color: var(--vp-c-red-1); }
.outcome.incomplete, .outcome.cannot-check { border-color: var(--vp-c-yellow-1); }
</style>
