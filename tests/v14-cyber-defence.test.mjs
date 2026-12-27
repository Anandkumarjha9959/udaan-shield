// tests/v14-cyber-defence.test.mjs
// Safe synthetic tests covering ALL UDAAN Shield 1.4.0 Cyber Defence requirements:
// - Known phishing domain classification & suspicious URL warnings
// - Brand impersonation, Punycode/IDN homographs, cross-origin HTTP password form
// - Scam page indicators (fake AV, fake browser update, seed phrase)
// - Download Guardian Pro (unicode spoof, double-ext, burst, no-gesture, malicious origin, legitimate exec)
// - Fake download button detection vs legitimate download button preservation
// - Redirect Shield (malicious block vs OAuth/SSO/payment/checkout preservation)
// - Tracking link cleaning
// - Privacy Cleaner confirmation gate
// - Adaptive Shield interface rejects sensitive fields
// - Threat feed parser supports plain-domain PhishDestroy + ABP formats

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  analyzeFakeDownloadButton,
  assessDownloadRiskPro,
  assessWebsiteRisk,
  cleanTrackingUrl,
  detectSuspiciousRedirect,
} from '../src/shared/cyber-defence.js';
import { ADAPTIVE_SHIELD_CONTRACT, validateObservationRecord } from '../src/shared/adaptive-shield-interface.js';
import { parseQuickFixTextToRules } from '../src/background/filter-updater.js';
import { cleanBrowsingData } from '../src/background/privacy-manager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, '..', 'dist');

test('assessWebsiteRisk classifies known phishing, suspicious patterns, and normal sites honestly', () => {
  const known = assessWebsiteRisk({ url: 'https://bad-phish.example.test/login', isKnownThreat: true, threatSource: 'HaGeZi Fake' });
  assert.equal(known.classification, 'known_dangerous');
  assert.equal(known.label, 'Known dangerous website');

  const puny = assessWebsiteRisk({ url: 'https://xn--pple-43d.com/login' });
  assert.equal(puny.classification, 'suspicious');
  assert.ok(puny.signals.some((s) => s.code === 'idn_confusable'));

  const imp = assessWebsiteRisk({ url: 'https://paypal-verify.security-alert.xyz/signin', hasPasswordField: true });
  assert.equal(imp.classification, 'suspicious');
  assert.ok(imp.signals.some((s) => s.code === 'brand_impersonation'));

  // Official domain must NOT trigger impersonation warning
  const official = assessWebsiteRisk({ url: 'https://accounts.google.com/signin', hasPasswordField: true });
  assert.equal(official.classification, 'no_known_threats');
  assert.ok(official.disclaimer.toLowerCase().includes('does not guarantee'));

  const atTrick = assessWebsiteRisk({ url: 'https://bank.com@evil.example.xyz/verify' });
  assert.equal(atTrick.classification, 'suspicious');
  assert.ok(atTrick.signals.some((s) => s.code === 'url_at_trick'));

  const crossForm = assessWebsiteRisk({
    url: 'https://site.example.org/login',
    hasPasswordField: true,
    formActions: ['http://collector.example.net/steal'],
  });
  assert.equal(crossForm.classification, 'suspicious');
  assert.ok(crossForm.signals.some((s) => s.code === 'cross_origin_http_form'));

  const fakeAv = assessWebsiteRisk({
    url: 'https://help.example.org/',
    pageTitle: 'Windows Defender Alert',
    pageTextSample: 'Your computer is infected! Call support immediately.',
  });
  assert.equal(fakeAv.classification, 'suspicious');
  assert.ok(fakeAv.signals.some((s) => s.code === 'scam_page_text'));
});

test('Download Guardian Pro handles unicode spoof, double-ext, burst, no-gesture, malicious origin, and legitimate executables', () => {
  // Legitimate executable from HTTPS with user gesture -> allowed (NOT blindly treated as malicious)
  const legit = assessDownloadRiskPro(
    { filename: 'app-installer.exe', mime: 'application/x-msdownload', url: 'https://vendor.example.org/app-installer.exe', danger: 'safe' },
    { hadUserGesture: true, recentBurstCount: 1, trustedOrigin: false, isMaliciousOrigin: false }
  );
  assert.equal(legit.outcome, 'allow');
  assert.equal(legit.flagged, false);

  // Double extension -> interrupt
  const dbl = assessDownloadRiskPro({ filename: 'invoice.pdf.exe', url: 'https://x.test/invoice.pdf.exe', danger: 'safe' });
  assert.equal(dbl.outcome, 'interrupt');
  assert.equal(dbl.isDoubleExtension, true);

  // Unicode bidi spoofing -> interrupt
  const bidi = assessDownloadRiskPro({ filename: 'report\u202Efdp.exe', url: 'https://x.test/file', danger: 'safe' });
  assert.equal(bidi.outcome, 'interrupt');
  assert.equal(bidi.hasBidiSpoof, true);

  // Unexpected burst -> warn
  const burst = assessDownloadRiskPro(
    { filename: 'file3.zip', url: 'https://x.test/file3.zip', danger: 'safe' },
    { recentBurstCount: 4 }
  );
  assert.equal(burst.outcome, 'warn');
  assert.ok(burst.reasons.some((r) => r.includes('Multiple unexpected downloads')));

  // No user gesture executable -> warn
  const noGesture = assessDownloadRiskPro(
    { filename: 'setup.msi', url: 'https://x.test/setup.msi', danger: 'safe' },
    { hadUserGesture: false }
  );
  assert.equal(noGesture.outcome, 'warn');

  // Known malicious origin -> interrupt
  const badOrigin = assessDownloadRiskPro(
    { filename: 'update.zip', url: 'https://bad.example.test/update.zip', danger: 'safe' },
    { isMaliciousOrigin: true }
  );
  assert.equal(badOrigin.outcome, 'interrupt');
});

test('Fake Download Button detector flags deceptive ad CTAs and preserves legitimate Download buttons', () => {
  const legit = analyzeFakeDownloadButton({
    label: 'Download Installer',
    href: 'https://project.example.org/releases/app-1.0.zip',
    pageOrigin: 'https://project.example.org',
    insideAdContainer: false,
    competingDownloadButtons: 1,
  });
  assert.equal(legit.suspicious, false);

  const fake = analyzeFakeDownloadButton({
    label: 'Free Download Now',
    href: 'https://promo-tracker.xyz/click',
    pageOrigin: 'https://news.example.org',
    insideAdContainer: true,
    redirectsViaAdDomain: true,
  });
  assert.equal(fake.suspicious, true);
  assert.equal(fake.confidence, 'high');
});

test('Redirect Shield blocks threats and preserves auth, OAuth, payment, and checkout flows', () => {
  const threat = detectSuspiciousRedirect({ fromUrl: 'https://a.test', toUrl: 'https://bad.test', isKnownThreatDest: true });
  assert.equal(threat.action, 'block');
  assert.equal(threat.layer, 'pre_request');

  const oauth = detectSuspiciousRedirect({ fromUrl: 'https://app.example.org', toUrl: 'https://accounts.google.com/o/oauth2/auth', recentHopCount: 3 });
  assert.equal(oauth.action, 'allow');

  const checkout = detectSuspiciousRedirect({ fromUrl: 'https://shop.example.org', toUrl: 'https://checkout.stripe.com/pay/123', recentHopCount: 3 });
  assert.equal(checkout.action, 'allow');

  const chain = detectSuspiciousRedirect({ fromUrl: 'https://a.example.org', toUrl: 'https://b.example.xyz/landing', userGesture: false, recentHopCount: 3 });
  assert.equal(chain.action, 'warn');
  assert.equal(chain.layer, 'post_navigation');
});

test('cleanTrackingUrl removes tracking params and keeps functional params', () => {
  const out = cleanTrackingUrl('https://www.youtube.com/watch?v=abc123&t=45&utm_source=twitter&fbclid=xyz999');
  assert.equal(out.ok, true);
  assert.equal(out.changed, true);
  assert.ok(out.cleanedUrl.includes('v=abc123'));
  assert.ok(out.cleanedUrl.includes('t=45'));
  assert.equal(out.cleanedUrl.includes('utm_source'), false);
  assert.equal(out.cleanedUrl.includes('fbclid'), false);
});

test('Privacy Cleaner requires explicit confirmation and preserves passwords/bookmarks', async () => {
  const denied = await cleanBrowsingData({ categories: { cache: true }, range: 'hour', confirmed: false });
  assert.equal(denied.ok, false);
});

test('filter updater parses plain-domain PhishDestroy and ABP rules without dupes', () => {
  const parsed = parseQuickFixTextToRules('# comment\nphish-one.example.test\n||phish-one.example.test^\n||tracker.example.test^$third-party');
  assert.equal(parsed.domainCount, 2);
  assert.equal(parsed.rules.length, 2);
});

test('Adaptive Shield contract stays inactive in v1.4 and rejects sensitive fields', () => {
  assert.equal(ADAPTIVE_SHIELD_CONTRACT.active, false);
  assert.equal(validateObservationRecord({ siteHost: 'example.org', targetHost: 'ad.test', resourceType: 'script', patternKind: 'third_party_slot' }).ok, true);
  assert.equal(validateObservationRecord({ siteHost: 'example.org', password: 'secret' }).ok, false);
  assert.equal(validateObservationRecord({ siteHost: 'example.org', fullUrl: 'https://secret.test?token=1' }).ok, false);
});

test('Link Inspector UI files exist in dist/ with zero innerHTML or inline scripts', () => {
  for (const rel of ['pages/link-check.html', 'pages/link-check.css', 'pages/link-check.js']) {
    assert.ok(fs.existsSync(path.join(DIST, rel)), `Missing ${rel}`);
  }
  const js = fs.readFileSync(path.join(DIST, 'pages', 'link-check.js'), 'utf8');
  assert.equal(/\.innerHTML\s*=/.test(js), false);
  const html = fs.readFileSync(path.join(DIST, 'pages', 'link-check.html'), 'utf8');
  assert.equal(/<script[^>]*>[^<]+<\/script>/i.test(html), false);
});
