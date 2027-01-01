import { ed25519VerifierKey, verifierFromKey, type NoteSigner } from "@tessellog/core";

type Hsm = {
  readonly publicKey: () => Promise<Uint8Array>;
  readonly signEd25519: (message: Uint8Array) => Promise<Uint8Array>;
};

export const hsmSigner = async (hsm: Hsm, name: string): Promise<NoteSigner> => {
  const verifierKey = ed25519VerifierKey({ name, publicKey: await hsm.publicKey() });
  if (!verifierKey.ok) throw new Error(verifierKey.error);
  const verifier = verifierFromKey(verifierKey.value);
  return {
    name,
    keyId: verifier.keyId,
    verifier,
    sign: async (message) => {
      const signature = await hsm.signEd25519(message);
      if (!(await verifier.verify(message, signature))) throw new Error("the HSM returned a signature that does not verify");
      return signature;
    },
  };
};
