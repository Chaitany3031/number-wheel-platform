/**
 * Payment Provider Abstraction — DISABLED PLACEHOLDER ONLY.
 *
 * Per Indian online gaming compliance (Promotion and Regulation of Online Gaming Act, 2025
 * and Rules, 2026), no real-money deposits, token purchases, stakes, or cashouts are permitted.
 * Any future activation requires a separate legal/compliance review and approved specification.
 */

export interface CreatePaymentInput {
  userId: string;
  amountMinorUnits: number;
  currency: string;
  referenceId: string;
}

export interface PaymentOperationResult {
  supported: false;
  code: 'PAYMENT_DISABLED_COMPLIANCE';
  message: string;
}

export interface IPaymentProvider {
  readonly providerName: string;
  readonly enabled: boolean;
  createPayment(input: CreatePaymentInput): Promise<PaymentOperationResult>;
  verifyPayment(paymentId: string): Promise<PaymentOperationResult>;
  getPaymentStatus(paymentId: string): Promise<PaymentOperationResult>;
  refundPayment(paymentId: string, reason: string): Promise<PaymentOperationResult>;
  handleWebhook(payload: unknown, signature: string): Promise<PaymentOperationResult>;
}

export class DisabledPaymentProvider implements IPaymentProvider {
  public readonly providerName = 'disabled_compliance_placeholder';
  public readonly enabled = false;

  private blocked(): PaymentOperationResult {
    return {
      supported: false,
      code: 'PAYMENT_DISABLED_COMPLIANCE',
      message:
        'Real-money payments and token purchases are disabled in this free-to-play demonstration platform.',
    };
  }

  async createPayment(_input: CreatePaymentInput): Promise<PaymentOperationResult> {
    return this.blocked();
  }

  async verifyPayment(_paymentId: string): Promise<PaymentOperationResult> {
    return this.blocked();
  }

  async getPaymentStatus(_paymentId: string): Promise<PaymentOperationResult> {
    return this.blocked();
  }

  async refundPayment(_paymentId: string, _reason: string): Promise<PaymentOperationResult> {
    return this.blocked();
  }

  async handleWebhook(_payload: unknown, _signature: string): Promise<PaymentOperationResult> {
    return this.blocked();
  }
}

export const paymentProvider: IPaymentProvider = new DisabledPaymentProvider();
