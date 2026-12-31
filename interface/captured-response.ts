/** A response that is kept instead of sent: what WebServer.callRoute() hands a route plugin when there is no socket. */
import http from 'node:http';

export class CapturedResponse extends http.ServerResponse {
  private readonly parts: Buffer[] = [];
  private begun = false;
  private finish!: (r: { status: number; text: string }) => void;
  /** The whole answer, once the route has ended it. */
  readonly done: Promise<{ status: number; text: string }>;

  constructor(req: http.IncomingMessage) {
    super(req);
    Object.defineProperty(this, 'headersSent', { get: () => this.begun });
    this.done = new Promise((resolve) => { this.finish = resolve; });
  }

  override writeHead(status: number): this {
    this.statusCode = status;
    this.begun = true;
    return this;
  }

  override write(chunk: unknown): boolean {
    this.begun = true;
    if (typeof chunk === 'string' || chunk instanceof Uint8Array) this.parts.push(Buffer.from(chunk as Uint8Array));
    return true;
  }

  override end(chunk?: unknown): this {
    if (chunk !== undefined && typeof chunk !== 'function') this.write(chunk);
    this.begun = true;
    this.finish({ status: this.statusCode, text: Buffer.concat(this.parts).toString('utf8') });
    this.emit('finish');
    return this;
  }
}
