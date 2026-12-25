import assert from 'node:assert/strict';
import test from 'node:test';
import { describeUserAgent, isMobileUserAgent } from '../src/lib/device.ts';
import {
  compareVersions,
  formatBytes,
  formatCountdown,
  formatDuration,
  formatRelativeTime,
  initialsFor,
  normalizeHandleInput,
  validHandleShape,
} from '../src/lib/format.ts';
import { buildPlanIcs, planFileName } from '../src/lib/ics.ts';

test('compareVersions orders dotted versions and strips leading v', () => {
  assert.equal(compareVersions('1.2.3', '1.2.2'), 1);
  assert.equal(compareVersions('1.2.2', '1.2.3'), -1);
  assert.equal(compareVersions('v1.2.3', '1.2.3'), 0);
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
  assert.equal(compareVersions('1.2', '1.2.0'), 0);
  assert.equal(compareVersions('2.0.0', '10.0.0'), -1);
});

test('relative time, countdown and duration formatting', () => {
  const now = Date.parse('2026-12-23T12:00:00.000Z');
  assert.equal(formatRelativeTime('2026-12-23T11:59:40.000Z', now), 'just now');
  assert.equal(formatRelativeTime('2026-12-23T12:00:20.000Z', now), 'in a moment');
  assert.equal(formatRelativeTime('2026-12-23T11:20:00.000Z', now), '40m ago');
  assert.equal(formatRelativeTime('2026-12-23T09:00:00.000Z', now), '3h ago');
  assert.equal(formatRelativeTime('2026-12-23T13:00:00.000Z', now), 'in 1h');
  assert.equal(formatRelativeTime('', now), '');
  assert.equal(formatRelativeTime('not-a-date', now), '');

  assert.equal(formatCountdown('2026-12-23T12:30:00.000Z', now), '30m left');
  assert.equal(formatCountdown('2026-12-23T13:30:00.000Z', now), '1h 30m left');
  assert.equal(formatCountdown('2026-12-23T14:00:00.000Z', now), '2h left');
  assert.equal(formatCountdown('2026-12-25T12:00:00.000Z', now), '2d left');
  assert.equal(formatCountdown('2026-12-24T13:00:00.000Z', now), '1d 1h left');
  assert.equal(formatCountdown('2026-12-23T12:00:10.000Z', now), 'under a minute left');
  assert.equal(formatCountdown('2026-12-23T11:59:00.000Z', now), 'fading out');

  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(65.4), '1:05');
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(900), '900 B');
  assert.equal(formatBytes(2048), '2 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');
});

test('handles normalize and validate the same rules on client and server', () => {
  assert.equal(normalizeHandleInput('  Ash_01 '), 'ash_01');
  assert.equal(validHandleShape('ash'), true);
  assert.equal(validHandleShape('a_b'), true);
  assert.equal(validHandleShape('ab'), false);
  assert.equal(validHandleShape('a'.repeat(21)), false);
  assert.equal(validHandleShape('a'.repeat(20)), true);
  assert.equal(validHandleShape('ash__01'), false);
  assert.equal(validHandleShape('_ash'), false);
  assert.equal(validHandleShape('Ash'), false);
});

test('initials and device descriptions', () => {
  assert.equal(initialsFor('  '), '?');
  assert.equal(initialsFor('mira'), 'M');
  assert.equal(initialsFor('Mira Solace'), 'MS');
  assert.equal(initialsFor('ana maria lopez'), 'AM');
  assert.equal(describeUserAgent(''), 'Unknown device');
  assert.equal(describeUserAgent('Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36'), 'Chrome on Windows');
  assert.equal(describeUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Version/18.0 Mobile Safari/604.1'), 'Safari on iOS');
  assert.equal(describeUserAgent('Mozilla/5.0 (Android 15) Firefox/133.0'), 'Firefox on Android');
  assert.equal(describeUserAgent('curl/8.7.1'), 'curl');
  assert.equal(isMobileUserAgent('Mozilla/5.0 (iPhone) Mobile'), true);
  assert.equal(isMobileUserAgent('Mozilla/5.0 (Windows NT 10.0)'), false);
});

test('ICS export produces escaped, folded RFC 5545 text', () => {
  const start = '2026-12-31T23:30:00.000Z';
  const ics = buildPlanIcs({
    id: 'plan-123',
    title: 'Dinner; with, friends',
    startsAt: start,
    location: 'Cafe, downtown',
    notes: 'Bring\\snacks\nand a warm coat',
    conversationTitle: 'Crew',
  });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.includes('BEGIN:VEVENT\r\n'));
  assert.ok(ics.includes('DTSTART:20261231T233000Z'));
  assert.ok(ics.includes('DTEND:20270101T003000Z'));
  assert.ok(ics.includes('SUMMARY:Dinner\\; with\\, friends'));
  assert.ok(ics.includes('LOCATION:Cafe\\, downtown'));
  assert.ok(ics.includes('DESCRIPTION:Bring\\\\snacks\\nand a warm coat\\n\\nPlanned in Crew on Vesten.'));
  assert.ok(ics.includes('UID:plan-123@hearth.demonz.org'));
  for (const line of ics.split('\r\n')) {
    assert.ok(line.length <= 74, `ICS line too long (${line.length}): ${line}`);
  }
  assert.throws(() => buildPlanIcs({ id: 'x', title: 'x', startsAt: 'nope', location: '', notes: '', conversationTitle: 'DM' }));
  const long = buildPlanIcs({
    id: 'p2',
    title: 'A'.repeat(200),
    startsAt: start,
    location: '',
    notes: '',
    conversationTitle: 'Crew',
  });
  assert.ok(long.includes('\r\n '));
  assert.equal(planFileName('Coffee & Cake!'), 'coffee-cake.ics');
  assert.equal(planFileName('!!!'), 'plan.ics');
});
