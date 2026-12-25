export class PushbackError extends Error {
  override readonly name: string = "PushbackError";

  constructor(message = "too many entries awaiting integration") {
    super(message);
  }
}

export class PushbackAntispamError extends PushbackError {
  override readonly name: string = "PushbackAntispamError";

  constructor() {
    super("antispam follower is too far behind");
  }
}

export class EntryTooLargeError extends Error {
  override readonly name: string = "EntryTooLargeError";

  constructor(size: number, limit: number) {
    super(`entry of ${size} bytes exceeds the ${limit}-byte limit`);
  }
}

export class LeaseLostError extends Error {
  override readonly name: string = "LeaseLostError";

  constructor(message = "lost the single-writer lease") {
    super(message);
  }
}

export class TreeStateChangedError extends Error {
  override readonly name: string = "TreeStateChangedError";

  constructor() {
    super("tree state changed while integrating: is another writer running?");
  }
}

export class CheckpointChangedError extends Error {
  override readonly name: string = "CheckpointChangedError";

  constructor() {
    super("the checkpoint changed while publishing: is another writer running?");
  }
}
