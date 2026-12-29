export class VendorPaymentError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = "VendorPaymentError";
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function paymentError(code, message, details) {
  return new VendorPaymentError(code, message, details);
}
