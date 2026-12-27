// tests/validators.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assessDownloadRisk,
  extractHostnameFromUrl,
  isHostAllowlisted,
  isValidMessage,
  normalizeHostname,
  parseAndValidateCustomRules,
  validateBackupSettings,
} from '../src/shared/validators.js';
import { LIMITS, MESSAGE_TYPES } from '../src/shared/constants.js';

test('normalizeHostname and extractHostnameFromUrl', () => {
  assert.equal(normalizeHostname('https://Example.COM/path?a=1'), 'example.com');
  assert.equal(normalizeHostname('sub.domain.org:8443/foo'), 'sub.domain.org');
  assert.equal(normalizeHostname('localhost'), 'localhost');
  assert.equal(normalizeHostname('127.0.0.1'), '127.0.0.1');
  assert.equal(normalizeHostname('not a domain!!'), null);
  assert.equal(normalizeHostname(''), null);
  assert.equal(extractHostnameFromUrl('chrome://extensions'), null);
  assert.equal(extractHostnameFromUrl('file:///C:/test.html'), null);
  assert.equal(extractHostnameFromUrl('https://docs.example.org/guide'), 'docs.example.org');
});

test('allowlist matching covers exact and subdomains without suffix bleed', () => {
  const list = ['example.com', 'trusted.org'];
  assert.equal(isHostAllowlisted('example.com', list), true);
  assert.equal(isHostAllowlisted('www.example.com', list), true);
  assert.equal(isHostAllowlisted('a.b.trusted.org', list), true);
  assert.equal(isHostAllowlisted('notexample.com', list), false);
  assert.equal(isHostAllowlisted('evil-example.com', list), false);
});

test('message allowlist rejects malformed and unknown messages', () => {
  assert.equal(isValidMessage({ type: MESSAGE_TYPES.GET_STATE }), true);
  assert.equal(isValidMessage({ type: 'EVAL_REMOTE_CODE' }), false);
  assert.equal(isValidMessage(null), false);
  assert.equal(isValidMessage(['GET_STATE']), false);
  assert.equal(isValidMessage({}), false);
});

test('custom rule validation accepts valid ABP network rules and rejects invalid ones', () => {
  const ok = parseAndValidateCustomRules([
    '! comment line',
    '||ads.example.test^$third-party,script',
    '@@||cdn.example.test^$image,domain=news.example.org',
  ].join('\n'));
  assert.equal(ok.ok, true);
  assert.equal(ok.rules.length, 2);
  assert.equal(ok.safeCount, 2);
  assert.equal(ok.unsafeCount, 0);
  assert.equal(ok.rules[0].condition.domainType, 'thirdParty');
  assert.deepEqual(ok.rules[0].condition.resourceTypes, ['script']);
  assert.equal(ok.rules[1].action.type, 'allow');
  assert.deepEqual(ok.rules[1].condition.initiatorDomains, ['news.example.org']);

  assert.equal(parseAndValidateCustomRules('example.com##.ad').ok, false);
  assert.equal(parseAndValidateCustomRules('/regex.*/').ok, false);
  assert.equal(parseAndValidateCustomRules('||bad.example^$unknownmod').ok, false);
  assert.equal(parseAndValidateCustomRules('||mix.example^$domain=a.com|~b.com').ok, false);
  assert.equal(parseAndValidateCustomRules('||ünicode.example^').ok, false);
});

test('custom rule validation enforces safe rule budget exhaustion cleanly', () => {
  const lines = [];
  for (let i = 0; i < LIMITS.USER_CUSTOM_SAFE_MAX + 10; i++) {
    lines.push(`||ad${i}.example.test^`);
  }
  const res = parseAndValidateCustomRules(lines.join('\n'));
  assert.equal(res.ok, false);
  assert.equal(res.rules.length, 0);
  assert.ok(res.errors.some((e) => e.includes('exceed limit')));
});

test('Download Guardian detects benign, executable, double-extension, bidi spoof, MIME mismatch, HTML smuggling, and danger enums', () => {
  const benign = assessDownloadRisk({
    filename: 'C:/Downloads/report-2026.pdf',
    mime: 'application/pdf',
    url: 'https://example.org/report-2026.pdf',
    danger: 'safe',
  });
  assert.equal(benign.flagged, false);
  assert.equal(benign.severity, 'low');

  const dbl = assessDownloadRisk({
    filename: 'invoice.pdf.exe',
    mime: 'application/x-msdownload',
    url: 'https://example.org/invoice.pdf.exe',
    danger: 'safe',
  });
  assert.equal(dbl.flagged, true);
  assert.equal(dbl.isDoubleExtension, true);
  assert.equal(dbl.severity, 'critical');

  const bidi = assessDownloadRisk({
    filename: 'photo\u202Egpj.scr',
    mime: 'application/octet-stream',
    url: 'https://example.org/file',
    danger: 'safe',
  });
  assert.equal(bidi.hasBidiSpoof, true);
  assert.equal(bidi.severity, 'critical');

  const mimeMismatch = assessDownloadRisk({
    filename: 'statement.pdf',
    mime: 'application/x-msdownload',
    url: 'https://example.org/statement.pdf',
    danger: 'safe',
  });
  assert.equal(mimeMismatch.severity, 'critical');

  const smuggling = assessDownloadRisk({
    filename: 'setup.msi',
    mime: 'application/x-msi',
    url: 'blob:https://example.org/1234',
    danger: 'safe',
  });
  assert.equal(smuggling.flagged, true);
  assert.equal(smuggling.severity, 'high');

  const sbCritical = assessDownloadRisk({
    filename: 'archive.zip',
    mime: 'application/zip',
    url: 'https://example.org/archive.zip',
    danger: 'accountCompromise',
  });
  assert.equal(sbCritical.severity, 'critical');

  const sbUncommon = assessDownloadRisk({
    filename: 'tool.exe',
    mime: 'application/x-msdownload',
    url: 'https://example.org/tool.exe',
    danger: 'uncommon',
  });
  assert.equal(sbUncommon.flagged, true);
  assert.equal(sbUncommon.severity, 'medium');
  assert.match(sbUncommon.disclaimer, /not a byte-level antivirus scan/i);
});

test('backup validation accepts valid config and rejects bad schemas/hostnames/rules/oversized inputs', () => {
  const valid = validateBackupSettings({
    settings: {
      schemaVersion: 1,
      enabled: true,
      allowlist: ['Example.COM', 'docs.example.org'],
      customRulesText: '||ads.example.test^$third-party',
      downloadGuardian: { enabled: true, autoCancelDoubleExtension: true },
    },
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.settings.allowlist, ['example.com', 'docs.example.org']);
  assert.equal(valid.settings.downloadGuardian.autoCancelDoubleExtension, true);

  assert.equal(validateBackupSettings({ schemaVersion: 999 }).ok, false);
  assert.equal(validateBackupSettings({ allowlist: ['not valid host'] }).ok, false);
  assert.equal(validateBackupSettings({ customRulesText: '/badregex/' }).ok, false);
  assert.equal(validateBackupSettings({ customRulesText: 'a'.repeat(LIMITS.BACKUP_MAX_BYTES + 10) }).ok, false);
});
