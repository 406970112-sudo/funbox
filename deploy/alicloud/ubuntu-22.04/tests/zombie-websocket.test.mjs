import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
function checkProxy(site) {
  for (const route of ['/api/v1/realtime/ws', '/api/v1/miniprogram/zombie/ws', '/api/v1/miniprogram/feature-events']) {
    const pieces = site.split('location = ' + route + ' {');
    assert.equal(pieces.length, 2, 'expected one WebSocket location for ' + route);
    const block = pieces[1].split('}')[0];
    assert.ok(block.includes('proxy_pass http://127.0.0.1:8080' + route + ';'));
    assert.ok(block.includes('proxy_http_version 1.1;'));
    assert.ok(block.includes('proxy_set_header Upgrade $http_upgrade;'));
    assert.ok(block.includes('proxy_set_header Connection "upgrade";'));
  }
  assert.equal(site.split('location = /healthz {').length, 2);
}

test('new and upgraded sites preserve WebSocket paths without duplicates', t => {
  const site = read('setup-domain.sh').split('<<EOF\n')[1].split('\nEOF')[0]
    .replaceAll('\\$', '$').replaceAll('$BACKEND_PORT', '8080').replaceAll('$WEB_ROOT', '/fixture');
  checkProxy(site);

  // Exercise only the existing-site rewriter, isolated from the machine's Nginx configuration.
  const dir = mkdtempSync(join(process.cwd(), '.zombie-proxy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = join(dir, 'site.conf');
  const update = read('update-server.sh').match(/^configure_nginx_api_proxies\(\) \{[\s\S]*?^\}/m)[0]
    .replaceAll('/etc/nginx/sites-available/', './');
  assert.ok(!update.includes('/etc/nginx'));
  const previous = site.replace(/location = \/api\/v1\/miniprogram\/feature-events \{[^}]+\}/, '');
  const legacy = previous.replace(/location = \/api\/v1\/miniprogram\/zombie\/ws \{[^}]+\}/, '');
  for (const input of [site, previous, legacy, read('templates/app.example.com.conf').replace('/var/www/__APP_NAME__/frontend', '/fixture')]) {
    writeFileSync(config, input);
    execFileSync(process.env.BASH_BIN || 'bash', ['-eu', '-c', [
      'log() { :; }', 'WEB_ROOT=/fixture', 'BACKEND_PORT=8080', 'EMAIL_AGENT_PORT=8081',
      update, 'configure_nginx_api_proxies', 'configure_nginx_api_proxies',
    ].join('\n')], { cwd: dir, env: { ...process.env, TMPDIR: dir } });
    checkProxy(readFileSync(config, 'utf8'));
  }
});
