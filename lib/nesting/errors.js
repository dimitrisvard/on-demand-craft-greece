/** An error of the nesting. The message is a sentence for the person who runs it. */
export class NestingError extends Error {
  constructor(message, code, details = {}) {
    super(message);
    this.name = 'NestingError';
    this.code = code;
    this.details = details;
  }
}
