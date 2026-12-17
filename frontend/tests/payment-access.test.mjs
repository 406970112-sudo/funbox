import assert from 'node:assert/strict';
import test from 'node:test';
import { paymentAccessIssue } from '../lib/payment-access.ts';

function issue(status, error, method = 'GET') {
  return paymentAccessIssue(status, { error, detail: 'unexpected detail' }, method);
}

test('401 requests a fresh login, regardless of the body', () => {
  assert.equal(issue(401, 'unauthorized').kind, 'login');
  assert.equal(paymentAccessIssue(401, null, 'GET').kind, 'login');
  assert.equal(issue(401, 'mini_admin_forbidden').kind, 'login');
});

test('only explicit payment permission failures suggest checking the account ID', () => {
  for (const method of ['GET', 'PUT', 'POST']) {
    const denied = issue(403, 'mini_admin_forbidden', method);
    assert.equal(denied.kind, 'permission');
    assert.match(denied.message, /支付管理/);
  }
  assert.equal(issue(403, 'xpay_config', 'PUT').kind, 'revoked');
  assert.equal(issue(403, 'xpay_config', 'GET').kind, 'denied');
});

test('origin errors and non-JSON gateway rejections are distinct from missing grants', () => {
  assert.equal(issue(403, 'origin_not_allowed').kind, 'origin');
  for (const body of [null, '<html>Forbidden</html>', {}, { error: 'unexpected', detail: 'unexpected detail' }]) {
    const denied = paymentAccessIssue(403, body, 'GET');
    assert.equal(denied.kind, 'denied');
    assert.doesNotMatch(denied.message, /unexpected detail|支付管理/);
  }
});

test('success, input, revision and service errors stay on their normal paths', () => {
  for (const status of [200, 400, 409, 503]) {
    assert.equal(issue(status, 'mini_admin_forbidden'), null);
    assert.equal(issue(status, 'xpay_config'), null);
  }
});
