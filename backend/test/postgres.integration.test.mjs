import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createServices } from '../services.mjs';
import { HttpError } from '../http-utils.mjs';

const { Pool } = pg;
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const base = dirname(fileURLToPath(import.meta.url));

test('PostgreSQL API services enforce ticket, daily, referral and unverified-score rules', { skip: !testDatabaseUrl }, async () => {
  const schema = `skybound_test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: testDatabaseUrl });
  let testPool;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    testPool = new Pool({ connectionString: testDatabaseUrl, options: `-c search_path=${schema}` });
    for (const file of ['001_initial.sql', '002_monetag_rewards.sql', '003_monetag_manual_claim.sql']) {
      const migration = await readFile(join(base, '..', 'migrations', file), 'utf8');
      await testPool.query(migration);
    }
    const config = {
      botUsername: 'SkyboundBot', miniAppShortName: 'play', dailyRewardTickets: 2,
      referralRewardTickets: 3, referralMinVerifiedGames: 0, runMaxDurationSeconds: 3600,
      telegramBotToken: 'integration-test-bot-token-never-real', ipRateLimitPerMinute: 9999,
      apiRateLimitPerMinute: 9999, monetagZoneId: 12486173,
    };
    const services = createServices({
      pool: testPool,
      config,
      verifyRunReport: async () => ({ verified: false, reason: 'test verifier intentionally rejects' }),
    });
    const inviter = { telegramId: '900000001', firstName: 'Test Inviter', lastName: '', username: 'inviter', photoUrl: null, startParam: null };
    const invitee = { telegramId: '900000002', firstName: 'Test Invitee', lastName: '', username: 'invitee', photoUrl: null, startParam: null };

    const account = await services.me(inviter);
    assert.equal(account.user.tickets, 0);
    await testPool.query('UPDATE skybound_users SET tickets = 1 WHERE telegram_id = $1', [inviter.telegramId]);

    const firstRun = await services.startGame(inviter, 'start-run-001');
    assert.equal(firstRun.ticketCost, 1);
    assert.equal(firstRun.ticketBalance, 0);
    const retryRun = await services.startGame(inviter, 'start-run-001');
    assert.equal(retryRun.runId, firstRun.runId);
    await assert.rejects(() => services.startGame(inviter, 'start-run-002'), (error) => error.code === 'ACTIVE_RUN_EXISTS');

    const result = await services.finishGame(inviter, firstRun.runId, {
      score: 20, crystals: 5, elapsedMs: 1200, seed: firstRun.seed,
      randomAlgorithm: 'mulberry32-v1', inputEvents: [0, 36],
    });
    assert.equal(result.verified, false);
    assert.equal(result.awardedCrystals, 0);
    assert.equal(result.user.totalCrystals, 0);
    assert.equal(result.user.bestScore, 0);
    assert.equal(result.user.gamesPlayed, 0);

    const daily = await services.claimDaily(inviter, 'daily-claim-0001');
    assert.equal(daily.ticketBalance, 2);
    const dailyRetry = await services.claimDaily(inviter, 'daily-claim-0001');
    assert.equal(dailyRetry.ticketBalance, 2);
    await assert.rejects(() => services.claimDaily(inviter, 'daily-claim-0002'), (error) => error.code === 'DAILY_COOLDOWN');

    const referralLink = new URL(account.referralLink);
    const startParam = referralLink.searchParams.get('startapp');
    const referred = await services.me({ ...invitee, startParam });
    assert.equal(referred.user.tickets, 0);
    const referralClaim = await services.claimReferrals(inviter, 'ref-claim-0001');
    assert.equal(referralClaim.ticketBalance, 5);
    const referralRetry = await services.claimReferrals(inviter, 'ref-claim-0001');
    assert.equal(referralRetry.ticketBalance, 5);


    const monetagUser = {
      telegramId: '900000003', firstName: 'Monetag Tester', lastName: '',
      username: 'monetagtester', photoUrl: null, startParam: null,
    };

    const initialStatus = await services.getMonetagStatus(monetagUser);
    assert.equal(initialStatus.progress, 0);
    assert.equal(initialStatus.target, 5);
    assert.equal(initialStatus.bonusTickets, 5);

    const nonValuedSession = await services.createMonetagSession(monetagUser);
    assert.ok(nonValuedSession.ymid);
    assert.equal(nonValuedSession.zoneId, 12486173);
    const nonValued = await services.processMonetagPostback({
      ymid: nonValuedSession.ymid, zoneId: 12486173, rewardEventType: 'non_valued',
    });
    assert.equal(nonValued.rewarded, false);

    await assert.rejects(
      () => services.claimMonetagMilestone(monetagUser),
      (error) => error.status === 409 && error.code === 'MONETAG_MILESTONE_NOT_READY',
    );

    for (let i = 0; i < 5; i += 1) {
      const session = await services.createMonetagSession(monetagUser);
      const reward = await services.processMonetagPostback({
        ymid: session.ymid, zoneId: 12486173, rewardEventType: 'valued',
      });
      assert.equal(reward.rewarded, true);
      assert.equal(reward.adTickets, 1);
      assert.equal(reward.bonusAwarded, false);
      assert.equal(reward.bonusTickets, 0);
      assert.equal(reward.progress, i + 1);
    }

    const afterMilestone = await services.getMonetagStatus(monetagUser);
    assert.equal(afterMilestone.progress, 5);
    assert.equal(afterMilestone.claimable, true);
    assert.equal(afterMilestone.cooldownActive, false);

    const beforeClaimBalance = await testPool.query(
      'SELECT tickets FROM skybound_users WHERE telegram_id = $1',
      [monetagUser.telegramId],
    );
    assert.equal(Number(beforeClaimBalance.rows[0].tickets), 5);

    const milestoneClaim = await services.claimMonetagMilestone(monetagUser);
    assert.equal(milestoneClaim.bonusAwarded, true);
    assert.equal(milestoneClaim.bonusTickets, 5);
    assert.equal(milestoneClaim.ticketBalance, 10);

    await assert.rejects(
      () => services.claimMonetagMilestone(monetagUser),
      (error) => error.status === 409 && error.code === 'MONETAG_COOLDOWN',
    );

    const afterClaim = await services.getMonetagStatus(monetagUser);
    assert.equal(afterClaim.progress, 0);
    assert.equal(afterClaim.claimable, false);
    assert.equal(afterClaim.cooldownActive, true);

    const cooldownSession = await services.createMonetagSession(monetagUser);
    const cooldownReward = await services.processMonetagPostback({
      ymid: cooldownSession.ymid, zoneId: 12486173, rewardEventType: 'valued',
    });
    assert.equal(cooldownReward.rewarded, true);
    assert.equal(cooldownReward.adTickets, 1);
    assert.equal(cooldownReward.bonusAwarded, false);
    assert.equal(cooldownReward.progress, 0);

    const duplicate = await services.processMonetagPostback({
      ymid: cooldownSession.ymid, zoneId: 12486173, rewardEventType: 'valued',
    });
    assert.equal(duplicate.duplicate, true);
    assert.equal(duplicate.rewarded, false);

    const monetagBalance = await testPool.query(
      'SELECT tickets FROM skybound_users WHERE telegram_id = $1',
      [monetagUser.telegramId],
    );
    assert.equal(Number(monetagBalance.rows[0].tickets), 11);

    const monetagLedger = await testPool.query(
      "SELECT delta, reason FROM skybound_ticket_transactions WHERE telegram_id = $1 AND reason IN ('monetag_ad_reward', 'monetag_milestone_bonus') ORDER BY id",
      [monetagUser.telegramId],
    );
    assert.equal(monetagLedger.rowCount, 7);
    assert.equal(monetagLedger.rows.filter((row) => row.reason === 'monetag_ad_reward').length, 6);
    assert.equal(monetagLedger.rows.filter((row) => row.reason === 'monetag_milestone_bonus').length, 1);

    const board = await services.leaderboard(inviter.telegramId, 'all-time', 100);
    assert.deepEqual(board.entries, []);
    assert.equal(board.currentPlayerRank, null);
    assert.equal(board.currentPlayerBestScore, null);
  } finally {
    await testPool?.end();
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
  }
});
