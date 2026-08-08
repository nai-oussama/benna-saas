import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { CustomerSessionService } from '../../customer-session/customer-session.service';
import { CustomerSessionGuard } from './customer-session.guard';

interface FakeRequest {
  cookies?: Record<string, string>;
  customerSession?: unknown;
}

function buildContext(cookies: Record<string, string> | undefined): {
  context: ExecutionContext;
  request: FakeRequest;
} {
  const request: FakeRequest = { cookies };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;

  return { context, request };
}

describe('CustomerSessionGuard', () => {
  it('rejects a request with no session cookie at all', () => {
    const customerSession = {
      cookieName: 'customer_session',
      verify: jest.fn(),
    };
    const guard = new CustomerSessionGuard(
      customerSession as unknown as CustomerSessionService,
    );
    const { context } = buildContext(undefined);

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
    expect(customerSession.verify).not.toHaveBeenCalled();
  });

  it('rejects an invalid/expired token with the same generic message a missing cookie gets', () => {
    const customerSession = {
      cookieName: 'customer_session',
      verify: jest.fn().mockImplementation(() => {
        throw new Error('jwt expired');
      }),
    };
    const guard = new CustomerSessionGuard(
      customerSession as unknown as CustomerSessionService,
    );
    const { context } = buildContext({ customer_session: 'bad-token' });

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('attaches the verified payload to the request and allows it through', () => {
    const payload = { sessionId: 's1', restaurantId: 'r1', tableId: 't1' };
    const customerSession = {
      cookieName: 'customer_session',
      verify: jest.fn().mockReturnValue(payload),
    };
    const guard = new CustomerSessionGuard(
      customerSession as unknown as CustomerSessionService,
    );
    const { context, request } = buildContext({
      customer_session: 'good-token',
    });

    const result = guard.canActivate(context);

    expect(result).toBe(true);
    expect(request.customerSession).toEqual(payload);
  });
});
