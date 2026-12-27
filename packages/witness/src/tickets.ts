export type Tickets = {
  readonly issue: (origin: string, checkpoint: Uint8Array) => Promise<Uint8Array>;
  readonly redeem: (origin: string, ticket: Uint8Array) => Promise<Uint8Array | undefined>;
};

const TAG_BYTES = 32;

const authenticated = (origin: string, checkpoint: Uint8Array): Uint8Array<ArrayBuffer> => {
  const name = new TextEncoder().encode(origin);
  const message = new Uint8Array(1 + name.length + checkpoint.length);
  message.set([name.length]);
  message.set(name, 1);
  message.set(checkpoint, 1 + name.length);
  return message;
};

export const createTickets = (): Tickets => {
  const key = crypto.subtle.generateKey({ name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return {
    issue: async (origin, checkpoint) => {
      const tag = new Uint8Array(await crypto.subtle.sign("HMAC", await key, authenticated(origin, checkpoint)));
      const ticket = new Uint8Array(checkpoint.length + TAG_BYTES);
      ticket.set(checkpoint);
      ticket.set(tag, checkpoint.length);
      return ticket;
    },
    redeem: async (origin, ticket) => {
      if (ticket.length < TAG_BYTES) {
        return undefined;
      }
      const checkpoint = ticket.slice(0, -TAG_BYTES);
      const valid = await crypto.subtle.verify("HMAC", await key, ticket.slice(-TAG_BYTES), authenticated(origin, checkpoint));
      return valid ? checkpoint : undefined;
    },
  };
};
