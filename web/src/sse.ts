// Incremental parser for text/event-stream. Feed it arbitrary network chunks; it returns complete events.

export interface SSEMessage {
  event: string;
  data: string;
}

export class SSEParser {
  private buf = "";

  /** Push a decoded chunk; returns every event completed by it (possibly none). */
  feed(chunk: string): SSEMessage[] {
    this.buf += chunk;
    const out: SSEMessage[] = [];
    // Events are separated by a blank line; accept \n\n, \r\n\r\n and \r\r.
    const sep = /\r\n\r\n|\n\n|\r\r/;
    let m: RegExpExecArray | null;
    while ((m = sep.exec(this.buf))) {
      const block = this.buf.slice(0, m.index);
      this.buf = this.buf.slice(m.index + m[0].length);
      const msg = parseBlock(block);
      if (msg) out.push(msg);
    }
    return out;
  }

  /** Flush a trailing event that was not followed by a blank line (stream closed). */
  end(): SSEMessage[] {
    const rest = this.buf;
    this.buf = "";
    const msg = rest.trim() ? parseBlock(rest) : null;
    return msg ? [msg] : [];
  }
}

function parseBlock(block: string): SSEMessage | null {
  let event = "message";
  const data: string[] = [];
  for (const raw of block.split(/\r\n|\n|\r/)) {
    if (!raw || raw.startsWith(":")) continue; // comment / keep-alive ping
    const i = raw.indexOf(":");
    const field = i === -1 ? raw : raw.slice(0, i);
    let value = i === -1 ? "" : raw.slice(i + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  if (!data.length) return null;
  return { event, data: data.join("\n") };
}
