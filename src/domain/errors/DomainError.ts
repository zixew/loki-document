export class DomainError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

export class InvalidFileError extends DomainError {
  constructor(message: string) {
    super('INVALID_FILE', message);
    this.name = 'InvalidFileError';
  }
}

export class InvalidPageRangeError extends DomainError {
  constructor(message: string) {
    super('INVALID_PAGE_RANGE', message);
    this.name = 'InvalidPageRangeError';
  }
}

export class CancelledError extends DomainError {
  constructor(message = 'Proses dibatalkan oleh pengguna.') {
    super('CANCELLED', message);
    this.name = 'CancelledError';
  }
}

export class ConversionFailedError extends DomainError {
  constructor(message: string) {
    super('CONVERSION_FAILED', message);
    this.name = 'ConversionFailedError';
  }
}
