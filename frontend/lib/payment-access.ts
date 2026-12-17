export type PaymentAccessIssue = {
  kind: 'login' | 'permission' | 'revoked' | 'origin' | 'denied';
  message: string;
};

// This describes a rejection only. The server checks the grant on every request.
export function paymentAccessIssue(status: number, body: unknown, method: string): PaymentAccessIssue | null {
  if (status === 401) {
    return { kind: 'login', message: '登录状态无效，请重新登录后再访问支付配置。' };
  }
  if (status !== 403) return null;
  const code = body && typeof body === 'object' && 'error' in body ? body.error : null;
  if (code === 'mini_admin_forbidden') {
    return { kind: 'permission', message: '当前账号没有小程序「支付管理」权限' };
  }
  if (method === 'PUT' && code === 'xpay_config') {
    return { kind: 'revoked', message: '保存时「支付管理」权限已撤销，本次修改未保存。' };
  }
  if (code === 'origin_not_allowed') {
    return { kind: 'origin', message: '当前网页来源未获允许，请核对访问域名和服务端跨域配置。' };
  }
  return { kind: 'denied', message: '请求被拒绝（403），请联系运维检查网关和接口访问限制。' };
}
