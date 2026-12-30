import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const bash = process.env.BASH_BIN || 'bash';

// Render just the heredoc, including the real shell escaping of Nginx variables.
function newSite(port = 8080) {
  const body = read('setup-domain.sh').split('<<EOF\n')[1].split('\nEOF')[0];
  return execFileSync(bash, ['-eu', '-c', 'cat <<EOF\n' + body + '\nEOF'], {
    encoding: 'utf8',
    env: { ...process.env, SERVER_NAMES: 'test.invalid', WEB_ROOT: '/fixture', BACKEND_PORT: port, EMAIL_AGENT_PORT: 8081 },
  });
}

function makeUpgrade(t) {
  // Run only the existing-site rewriter, isolated from the machine's Nginx configuration.
  const dir = mkdtempSync(join(process.cwd(), '.zombie-proxy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = join(dir, 'site.conf');
  const update = read('update-server.sh').match(/^configure_nginx_api_proxies\(\) \{[\s\S]*?^\}/m)[0]
    .replaceAll('/etc/nginx/sites-available/', './');
  assert.ok(!update.includes('/etc/nginx'));
  return (input, port = 8080) => {
    writeFileSync(config, input);
    execFileSync(bash, ['-eu', '-c', ['log() { :; }', update, 'configure_nginx_api_proxies'].join('\n')], {
      cwd: dir, env: { ...process.env, TMPDIR: dir, WEB_ROOT: '/fixture', BACKEND_PORT: port, EMAIL_AGENT_PORT: 8081 },
    });
    return readFileSync(config, 'utf8');
  };
}

function checkProxy(site) {
  for (const route of ['/api/v1/realtime/ws', '/api/v1/miniprogram/zombie/ws', '/api/v1/miniprogram/hotstreet/ws', '/api/v1/miniprogram/feature-events']) {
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

function checkLibrary(site, port) {
  const blocks = [...site.matchAll(/location\s+\^~\s+\/miniprogram\/library\/\s*\{([^}]+)\}/g)];
  assert.equal(blocks.length, 1);
  const lines = blocks[0][1].split('\n').map(s => s.trim());
  for (const directive of [
    'access_log off;',
    `proxy_pass http://127.0.0.1:${port}/miniprogram/library/;`,
    'proxy_set_header Range $http_range;',
    'proxy_set_header If-Range $http_if_range;',
    'proxy_set_header Accept-Encoding "";',
    'gzip off;',
    'proxy_buffering off;',
    'proxy_request_buffering off;',
    'proxy_max_temp_file_size 0;',
    'proxy_cache off;',
  ]) assert.ok(lines.includes(directive), directive);
  assert.ok(blocks[0].index > site.indexOf('root /fixture;'));
  assert.ok(blocks[0].index + blocks[0][0].length < site.lastIndexOf('}'));
  assert.doesNotMatch(site, /location\s+(?:\^~\s+)?\/miniprogram\/\s*\{/);
}

test('new and upgraded sites preserve WebSocket paths without duplicates', t => {
  const site = newSite();
  checkProxy(site);
  const upgrade = makeUpgrade(t);
  const previous = site.replace(/location = \/api\/v1\/miniprogram\/hotstreet\/ws \{[^}]+\}/, '').replace(/location = \/api\/v1\/miniprogram\/feature-events \{[^}]+\}/, '');
  const legacy = previous.replace(/location = \/api\/v1\/miniprogram\/zombie\/ws \{[^}]+\}/, '');
  for (const input of [site, previous, legacy, read('templates/app.example.com.conf').replace('/var/www/__APP_NAME__/frontend', '/fixture')]) {
    const updated = upgrade(input);
    checkProxy(updated);
    assert.equal(upgrade(updated), updated);
  }
});

test('fresh project deployment sends listening media to the configured backend before and after upgrades', t => {
  const template = 'templates/app.example.com.conf';
  const render = read('deploy-project.sh').split(template + '"')[0].split('\nsed \\\n').at(-1);
  const substitutions = render.split('\n').filter(line => line.trimStart().startsWith('-e '));
  const site = execFileSync(bash, ['-eu', '-c', ['sed \\', ...substitutions, '-e ""'].join('\n')], {
    encoding: 'utf8', input: read(template),
    env: { ...process.env, APP_DOMAIN: 'test.invalid', APP_NAME: 'myapp', SERVER_PORT: '8377' },
  }).replace('/var/www/myapp/frontend', '/fixture');
  assert.match(site, /root \/fixture;/);
  checkLibrary(site, 8377);
  const upgrade = makeUpgrade(t);
  const updated = upgrade(site, 8388);
  checkLibrary(updated, 8388);
  assert.equal(upgrade(updated, 8388), updated);
});

test('media proxy preserves byte ranges, streams without disk cache and omits keys from access logs', t => {
  const upgrade = makeUpgrade(t);
  const site = newSite(8311);
  checkLibrary(site, 8311);
  const previous = site.replace(/  # BEGIN my-first-expo-app api proxies[\s\S]*?# END my-first-expo-app api proxies\n/, '');
  assert.doesNotMatch(previous, /\/miniprogram\/library\//);
  const upgraded = upgrade(previous, 8311);
  checkLibrary(upgraded, 8311);
  assert.equal(upgrade(upgraded, 8311), upgraded);
  const portChange = upgrade(site, 8300);
  checkLibrary(portChange, 8300);
  assert.equal(upgrade(portChange, 8300), portChange);
});

test('existing manual media routes and unrelated sites are preserved', t => {
  const upgrade = makeUpgrade(t);
  const site = newSite().replace(/^  # (?:BEGIN|END) my-first-expo-app api proxies\n/gm, '');
  for (const existing of [site, site.replace('location ^~ /miniprogram/library/', 'location /miniprogram/library/')]) {
    const result = upgrade(existing, 8500);
    assert.equal(result.match(/location\s+(?:\^~\s+)?\/miniprogram\/library\//g).length, 1);
    assert.ok(result.includes('proxy_pass http://127.0.0.1:8080/miniprogram/library/;'));
    assert.equal(upgrade(result), result);
  }
  const unrelated = site.replace('root /fixture;', 'root /another-site;');
  assert.equal(upgrade(unrelated), unrelated);
});
