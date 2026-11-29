import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_WALLETS,
  createCustomTrip,
  createJapanInternshipPreset,
} from '../../db/seed';
import {
  calculateTripForecast,
  calculateTripMetrics,
  calculateWalletBalances,
  inferExpensePhase,
} from '../analyticsService';
import {
  buildSampleTravelCardCsv,
  detectCsvColumns,
  guessCategoryFromMerchant,
  normalizeCsvDate,
  parseCsvText,
  parseStatementRows,
} from '../csvImportService';
import {
  buildScholarshipWorkbook,
  buildScholarshipZipArchive,
} from '../exportService';
import { convertCurrency, formatCurrency, toJpy, toThb } from '../fxService';
import {
  buildRecurringBillsIcs,
  computeRecurringSchedule,
  listTripMonthKeys,
} from '../recurringService';
import { buildNextVoucherCode, buildVoucherCodeBatch } from '../voucherService';
import { normalizeDetectedDate, parseAiOcrJsonResponse } from '../aiOcrService';
import {
  decryptBackupText,
  encryptBackupText,
  isEncryptedBackupText,
  isValidPin,
  hashPin,
  verifyPin,
} from '../securityService';
import {
  calculateTripScenarioSimulation,
  getItemScenarioAmount,
} from '../scenarioService';
import { isIosWebBrowser } from '../fileDelivery';
import type {
  PlannedExpenseItem,
  ReceiptAttachment,
  Transaction,
} from '../../types/models';

describe('TabiLedger Core Services', () => {
  it('converts JPY and THB accurately with locked FX rate snapshots', () => {
    expect(toThb(10000, 'JPY', 0.23)).toBe(2300);
    expect(toThb(19850, 'THB', 0.23)).toBe(19850);
    expect(toJpy(2300, 'THB', 0.23)).toBe(10000);
    expect(convertCurrency(5000, 'THB', 'JPY', 0.25)).toBe(20000);
    expect(formatCurrency(48000, 'JPY')).toBe('¥48,000');
  });

  it('infers expensePhase accurately for backdated pre-trip and in-trip dates', () => {
    const { trip } = createJapanInternshipPreset('t1', '2026-06-01');
    expect(inferExpensePhase('2026-04-15', trip)).toBe('pre_trip');
    expect(inferExpensePhase('2026-06-01', trip)).toBe('in_trip');
    expect(inferExpensePhase('2026-09-28', trip)).toBe('in_trip');
    expect(inferExpensePhase('2026-10-05', trip)).toBe('post_trip');
  });

  it('separates pre-trip flight costs from in-Japan daily average and tracks side-trips', () => {
    const { trip, budgets } = createJapanInternshipPreset('t_jp', '2026-06-01');
    const txs: Transaction[] = [
      {
        id: 'tx_flight',
        type: 'expense',
        transactionDate: '2026-04-10', // backdated pre-trip!
        receiptDate: '2026-04-09',
        amount: 23000,
        currency: 'THB', // 100,000 JPY equivalent
        fxRate: 0.23,
        thbAmount: 23000,
        walletId: 'w_thb_bank',
        tripId: trip.id,
        categoryId: 'cat_flights',
        merchant: 'ANA Flight',
        note: 'Roundtrip ticket',
        tags: ['PreTripFlight'],
        reimbursementStatus: 'claimable',
        voucherCode: 'JP26-0001',
        createdAt: '2026-04-10T00:00:00Z',
        updatedAt: '2026-04-10T00:00:00Z',
        syncStatus: 'local',
      },
      {
        id: 'tx_dorm',
        type: 'expense',
        transactionDate: '2026-06-02',
        receiptDate: '2026-06-02',
        amount: 48000,
        currency: 'JPY',
        fxRate: 0.23,
        thbAmount: 11040,
        walletId: 'w_travel_card',
        tripId: trip.id,
        categoryId: 'cat_dorm_rent',
        merchant: 'Tsukuba Dorm',
        note: 'Month 1',
        tags: [],
        reimbursementStatus: 'submitted',
        voucherCode: 'JP26-0002',
        createdAt: '2026-06-02T00:00:00Z',
        updatedAt: '2026-06-02T00:00:00Z',
        syncStatus: 'local',
      },
      {
        id: 'tx_kyoto',
        type: 'expense',
        transactionDate: '2026-06-08',
        receiptDate: '2026-06-08',
        amount: 12000,
        currency: 'JPY',
        fxRate: 0.23,
        thbAmount: 2760,
        walletId: 'w_travel_card',
        tripId: trip.id,
        categoryId: 'cat_sightseeing',
        merchant: 'JR Kyoto',
        note: 'Weekend sightseeing',
        tags: ['KyotoWeekend'],
        reimbursementStatus: 'personal',
        voucherCode: 'JP26-0003',
        createdAt: '2026-06-08T00:00:00Z',
        updatedAt: '2026-06-08T00:00:00Z',
        syncStatus: 'local',
      },
    ];

    const receipts: ReceiptAttachment[] = [
      {
        id: 'rc1',
        transactionId: 'tx_flight',
        fileName: 'flight.jpg',
        mimeType: 'image/jpeg',
        dataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        thumbnailUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        sizeBytes: 100,
        capturedAt: '2026-04-10T00:00:00Z',
        updatedAt: '2026-04-10T00:00:00Z',
      },
    ];

    const metrics = calculateTripMetrics({
      trip,
      transactions: txs,
      budgets,
      categories: DEFAULT_CATEGORIES,
      receipts,
      todayStr: '2026-06-10', // Day 10
    });

    expect(metrics.elapsedDays).toBe(10);
    expect(metrics.preTripSpentThb).toBe(23000);
    expect(metrics.inTripSpentTarget).toBe(60000); // 48000 dorm + 12000 kyoto
    expect(metrics.inTripDailyAvgTarget).toBe(6000); // 60000 / 10 days (excludes 100k flight!)
    expect(metrics.totalSpentTarget).toBe(160000); // includes 100k pre-trip + 60k in-trip
    expect(metrics.buckets.leisure.targetAmount).toBe(12000);
    expect(metrics.sideTrips[0]?.tag).toBe('#KyotoWeekend');
    expect(metrics.missingReceiptCount).toBe(1); // tx_dorm has submitted status & no receipt
  });

  it('computes wallet balances accurately across multi-currency transfers', () => {
    const txs: Transaction[] = [
      {
        id: 't_xfer',
        type: 'transfer',
        transactionDate: '2026-06-01',
        receiptDate: '2026-06-01',
        amount: 5000,
        currency: 'JPY',
        fxRate: 0.23,
        thbAmount: 1150,
        walletId: 'w_jpy_cash',
        toWalletId: 'w_ic_card',
        merchant: 'Suica Charge',
        note: '',
        tags: [],
        reimbursementStatus: 'personal',
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
        syncStatus: 'local',
      },
    ];
    const balances = calculateWalletBalances(DEFAULT_WALLETS, txs);
    expect(balances.get('w_jpy_cash')).toBe(30000);
    expect(balances.get('w_ic_card')).toBe(8200);
  });

  it('generates incremental voucher codes without collision', () => {
    const { trip } = createJapanInternshipPreset('t1', '2026-06-01');
    const code = buildNextVoucherCode(
      [{ voucherCode: 'JP26-0001' }, { voucherCode: 'JP26-0004' }],
      trip,
    );
    expect(code).toBe('JP26-0005');
  });

  it('builds 4-sheet Excel workbook with formulas and ZIP bundle with renamed receipts', async () => {
    const { trip } = createJapanInternshipPreset('t1', '2026-06-01');
    const txs: Transaction[] = [
      {
        id: 'tx_1',
        type: 'expense',
        transactionDate: '2026-05-01',
        receiptDate: '2026-04-29',
        amount: 19500,
        currency: 'THB',
        fxRate: 0.23,
        thbAmount: 19500,
        walletId: 'w_thb_bank',
        tripId: trip.id,
        categoryId: 'cat_flights',
        merchant: 'ANA Airlines',
        note: 'BKK-NRT',
        tags: ['PreTripFlight'],
        reimbursementStatus: 'claimable',
        voucherCode: 'JP26-0001',
        createdAt: '2026-05-01T00:00:00Z',
        updatedAt: '2026-05-01T00:00:00Z',
        syncStatus: 'local',
      },
    ];
    const receipts: ReceiptAttachment[] = [
      {
        id: 'rc_1',
        transactionId: 'tx_1',
        fileName: 'slip.jpg',
        mimeType: 'image/jpeg',
        dataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        thumbnailUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        sizeBytes: 120,
        capturedAt: '2026-05-01T00:00:00Z',
        updatedAt: '2026-05-01T00:00:00Z',
      },
    ];

    const wb = await buildScholarshipWorkbook({
      trip,
      transactions: txs,
      categories: DEFAULT_CATEGORIES,
      wallets: DEFAULT_WALLETS,
      receipts,
      scope: 'all',
      language: 'th',
    });

    expect(wb.worksheets.map((s) => s.name)).toEqual([
      'Summary Dashboard',
      'All Transactions',
      'Scholarship Claim',
      'Dorm & Fixed Costs',
    ]);

    const zipRes = await buildScholarshipZipArchive({
      trip,
      transactions: txs,
      categories: DEFAULT_CATEGORIES,
      wallets: DEFAULT_WALLETS,
      receipts,
      scope: 'claimable_only',
      language: 'th',
    });
    expect(zipRes.fileCount).toBe(1);

    const zipLoaded = await JSZip.loadAsync(await zipRes.blob.arrayBuffer());
    const fileNames = Object.keys(zipLoaded.files);
    expect(fileNames.some((n) => n.endsWith('.xlsx'))).toBe(true);
    expect(fileNames.some((n) => n.includes('JP26-0001_2026-04-29'))).toBe(true);
    expect(fileNames).toContain('README_SUMMARY.txt');
  });

  it('normalizes Japanese Reiwa & Thai Buddhist Era receipt dates accurately', () => {
    expect(normalizeDetectedDate('2026-05-12')).toBe('2026-05-12');
    expect(normalizeDetectedDate('令和8年5月12日')).toBe('2026-05-12');
    expect(normalizeDetectedDate('R8.11.03')).toBe('2026-11-03');
    expect(normalizeDetectedDate('2569-04-15')).toBe('2026-04-15');
    expect(normalizeDetectedDate('19/08/2569')).toBe('2026-08-19');
  });

  it('parses Gemini AI OCR JSON response including markdown-fenced output and category validation', () => {
    const fenced = [
      '```json',
      '{',
      '  "merchant": "7-Eleven つくば店",',
      '  "amount": 860,',
      '  "currency": "JPY",',
      '  "receiptDate": "令和8年11月25日",',
      '  "categoryId": "cat_food",',
      '  "taxSummary": "消費税8% ¥63",',
      '  "summaryNote": "Bento & Green Tea"',
      '}',
      '```',
    ].join('\n');

    const meta = parseAiOcrJsonResponse(fenced, DEFAULT_CATEGORIES);
    expect(meta.detectedMerchant).toBe('7-Eleven つくば店');
    expect(meta.detectedAmount).toBe(860);
    expect(meta.detectedCurrency).toBe('JPY');
    expect(meta.detectedDate).toBe('2026-11-25');
    expect(meta.suggestedCategoryId).toBe('cat_food');
    expect(meta.taxSummary).toBe('消費税8% ¥63');
    expect(meta.summaryNote).toBe('Bento & Green Tea');

    const badCat = parseAiOcrJsonResponse('{"categoryId": "non_existent", "amount": "invalid"}', DEFAULT_CATEGORIES);
    expect(badCat.suggestedCategoryId).toBeUndefined();
    expect(badCat.detectedAmount).toBeUndefined();
  });

  it('allocates sequential batch voucher codes without collision', () => {
    const { trip } = createJapanInternshipPreset('t_batch', '2026-06-01');
    const codes = buildVoucherCodeBatch(
      [{ voucherCode: 'JP26-0001' }, { voucherCode: 'JP26-0004' }],
      trip,
      3,
    );
    expect(codes).toEqual(['JP26-0005', 'JP26-0006', 'JP26-0007']);
    expect(buildVoucherCodeBatch([], trip, 0)).toEqual([]);
  });

  it('computes recurring monthly schedule statuses and valid RFC 5545 .ics calendar', () => {
    const { trip, budgets } = createJapanInternshipPreset('t_rec', '2026-06-01');
    const paidTxs: Transaction[] = [
      {
        id: 'tx_dorm_jun',
        type: 'expense',
        transactionDate: '2026-06-25',
        receiptDate: '2026-06-25',
        amount: 48000,
        currency: 'JPY',
        fxRate: 0.23,
        thbAmount: 11040,
        walletId: 'w_travel_card',
        tripId: trip.id,
        categoryId: 'cat_dorm_rent',
        merchant: 'Tsukuba Residence',
        note: '',
        tags: [],
        reimbursementStatus: 'claimable',
        voucherCode: 'JP26-0001',
        createdAt: '2026-06-25T00:00:00Z',
        updatedAt: '2026-06-25T00:00:00Z',
        syncStatus: 'local',
      },
      {
        id: 'tx_sim_jun',
        type: 'expense',
        transactionDate: '2026-06-05',
        receiptDate: '2026-06-05',
        amount: 3000,
        currency: 'JPY',
        fxRate: 0.23,
        thbAmount: 690,
        walletId: 'w_travel_card',
        tripId: trip.id,
        categoryId: 'cat_sim_wifi',
        merchant: 'IIJmio',
        note: '',
        tags: [],
        reimbursementStatus: 'claimable',
        voucherCode: 'JP26-0002',
        createdAt: '2026-06-05T00:00:00Z',
        updatedAt: '2026-06-05T00:00:00Z',
        syncStatus: 'local',
      },
    ];

    const summary = computeRecurringSchedule({
      trip,
      budgets,
      categories: DEFAULT_CATEGORIES,
      transactions: paidTxs,
      todayStr: '2026-06-24',
    });

    expect(summary.tripMonthKeys).toEqual(['2026-06', '2026-07', '2026-08', '2026-09']);
    const junDorm = summary.currentMonthItems.find((i) => i.categoryId === 'cat_dorm_rent');
    const junCommuter = summary.currentMonthItems.find(
      (i) => i.categoryId === 'cat_commuter_pass',
    );
    const junUtils = summary.currentMonthItems.find((i) => i.categoryId === 'cat_utilities');
    expect(junDorm?.status).toBe('paid');
    expect(junCommuter?.status).toBe('overdue');
    expect(junUtils?.status).toBe('due_soon');
    // 4 months * (48k + 8k + 3k + 8k = 67k) = 268k minus 51k paid = 217k remaining
    expect(summary.remainingFixedTarget).toBe(217000);

    const ics = buildRecurringBillsIcs({
      trip,
      budgets,
      categories: DEFAULT_CATEGORIES,
      language: 'en',
    });
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('END:VCALENDAR');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('TRIGGER:-P2D');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260625');
  });

  it('forecasts 4-month runway accurately excluding lump-sum fixed dorm rent from daily burn', () => {
    const { trip, budgets } = createJapanInternshipPreset('t_fc', '2026-06-01');
    const baseTxs: Transaction[] = [
      {
        id: 'tx_fc_flight',
        type: 'expense',
        transactionDate: '2026-05-01',
        receiptDate: '2026-05-01',
        amount: 23000,
        currency: 'THB', // 100k JPY equiv
        fxRate: 0.23,
        thbAmount: 23000,
        walletId: 'w_thb_bank',
        tripId: trip.id,
        categoryId: 'cat_flights',
        merchant: 'ANA',
        note: '',
        tags: [],
        reimbursementStatus: 'claimable',
        createdAt: '2026-05-01T00:00:00Z',
        updatedAt: '2026-05-01T00:00:00Z',
        syncStatus: 'local',
      },
      {
        id: 'tx_fc_dorm',
        type: 'expense',
        transactionDate: '2026-06-25',
        receiptDate: '2026-06-25',
        amount: 48000,
        currency: 'JPY',
        fxRate: 0.23,
        thbAmount: 11040,
        walletId: 'w_travel_card',
        tripId: trip.id,
        categoryId: 'cat_dorm_rent',
        merchant: 'Dorm',
        note: '',
        tags: [],
        reimbursementStatus: 'claimable',
        createdAt: '2026-06-25T00:00:00Z',
        updatedAt: '2026-06-25T00:00:00Z',
        syncStatus: 'local',
      },
      {
        id: 'tx_fc_living',
        type: 'expense',
        transactionDate: '2026-06-15',
        receiptDate: '2026-06-15',
        amount: 30000,
        currency: 'JPY',
        fxRate: 0.23,
        thbAmount: 6900,
        walletId: 'w_jpy_cash',
        tripId: trip.id,
        categoryId: 'cat_food',
        merchant: 'Daily Meals',
        note: '',
        tags: [],
        reimbursementStatus: 'personal',
        createdAt: '2026-06-15T00:00:00Z',
        updatedAt: '2026-06-15T00:00:00Z',
        syncStatus: 'local',
      },
    ];

    const todayStr = '2026-06-30'; // 30 elapsed days, 90 remaining
    const metrics = calculateTripMetrics({
      trip,
      transactions: baseTxs,
      budgets,
      categories: DEFAULT_CATEGORIES,
      receipts: [],
      todayStr,
    });
    const forecast = calculateTripForecast({
      trip,
      metrics,
      budgets,
      categories: DEFAULT_CATEGORIES,
      transactions: baseTxs,
      todayStr,
    });

    expect(forecast.actualVariableDailyBurnTarget).toBe(1000); // 30000 / 30 days (excludes flight & dorm!)
    expect(forecast.remainingFixedBillsTarget).toBe(220000); // 268k - 48k paid dorm
    expect(forecast.projectedRemainingVariableTarget).toBe(90000); // 1000 * 90 days
    expect(forecast.projectedEndTotalTarget).toBe(488000); // 178k spent + 220k fixed + 90k var
    expect(forecast.healthStatus).toBe('on_track');
    expect(forecast.trajectory.length).toBe(5); // Pre-Trip + 4 months
    expect(forecast.trajectory[forecast.trajectory.length - 1]?.projectedThb).toBe(
      Math.round(forecast.projectedEndTotalThb),
    );

    const overspendTxs = [
      ...baseTxs,
      {
        ...baseTxs[2],
        id: 'tx_fc_splurge',
        amount: 240000,
        thbAmount: 55200,
      },
    ];
    const mOver = calculateTripMetrics({
      trip,
      transactions: overspendTxs,
      budgets,
      categories: DEFAULT_CATEGORIES,
      receipts: [],
      todayStr,
    });
    const fOver = calculateTripForecast({
      trip,
      metrics: mOver,
      budgets,
      categories: DEFAULT_CATEGORIES,
      transactions: overspendTxs,
      todayStr,
    });
    expect(fOver.healthStatus).toBe('over_budget');
  });

  it('parses Travel Card CSV statements, guesses categories, and detects duplicates', () => {
    const csvWithBom =
      '\uFEFFDate,Description,Foreign Amount,Currency,THB Amount\r\n' +
      '15/08/2569,"7-Eleven, Tsukuba",-740,JPY,170.20\r\n' +
      '2026-08-16,JR East Shinkansen Kyoto,-14170,JPY,3259.10\r\n';

    const grid = parseCsvText(csvWithBom);
    expect(grid.length).toBe(3);
    expect(grid[1][1]).toBe('7-Eleven, Tsukuba');
    expect(normalizeCsvDate('15/08/2569')).toBe('2026-08-15');
    expect(guessCategoryFromMerchant('JR East Shinkansen Kyoto', DEFAULT_CATEGORIES)).toBe(
      'cat_sightseeing',
    );
    expect(guessCategoryFromMerchant('Matsumoto Kiyoshi Drug', DEFAULT_CATEGORIES)).toBe(
      'cat_health',
    );

    const sampleCsv = buildSampleTravelCardCsv('2026-07-10');
    const sampleGrid = parseCsvText(sampleCsv);
    const mapping = detectCsvColumns(sampleGrid[0]);
    expect(mapping).toEqual({
      dateCol: 0,
      merchantCol: 1,
      amountCol: 2,
      currencyCol: 3,
      thbAmountCol: 4,
    });

    const existingTxs: Transaction[] = [
      {
        id: 'tx_existing_711',
        type: 'expense',
        transactionDate: '2026-07-09',
        receiptDate: '2026-07-09',
        amount: 740,
        currency: 'JPY',
        fxRate: 0.23,
        thbAmount: 170.2,
        walletId: 'w_ic_card',
        merchant: '7-Eleven つくば店',
        note: '',
        tags: [],
        reimbursementStatus: 'personal',
        createdAt: '2026-07-09T00:00:00Z',
        updatedAt: '2026-07-09T00:00:00Z',
        syncStatus: 'local',
      },
    ];

    const parsed = parseStatementRows({
      rows: sampleGrid,
      mapping,
      defaultCurrency: 'JPY',
      defaultFxRate: 0.23,
      categories: DEFAULT_CATEGORIES,
      existingTransactions: existingTxs,
    });

    expect(parsed.length).toBe(6);
    expect(parsed[0].duplicateOf?.id).toBe('tx_existing_711');
    expect(parsed[0].selected).toBe(false);
    expect(parsed[1].selected).toBe(true);
    expect(parsed[4].suggestedCategoryId).toBe('cat_health');
  });

  it('creates clean custom trips with arbitrary dates, currencies, and side-trips', () => {
    const custom = createCustomTrip({
      id: 'trip_cnx',
      name: 'ทริปเชียงใหม่ 4 วัน',
      destination: 'Chiang Mai, Thailand',
      prefixCode: 'cnx26',
      startDate: '2026-08-10',
      endDate: '2026-08-13',
      targetCurrency: 'THB',
      totalBudgetTarget: 15000,
      defaultFxRate: 0.23,
      status: 'upcoming',
      template: 'custom',
      notes: 'Long weekend',
    });

    expect(custom.trip.prefixCode).toBe('CNX26');
    expect(custom.trip.targetCurrency).toBe('THB');
    expect(custom.trip.fundingSources).toEqual([]);
    expect(custom.trip.sideTrips).toEqual([]);
    expect(custom.budgets.length).toBe(4);
    expect(custom.budgets.every((b) => !b.isRecurring)).toBe(true);

    const jpTemplate = createCustomTrip({
      id: 'trip_osaka',
      name: 'Osaka Summer Lab',
      destination: 'Osaka',
      prefixCode: 'OSA',
      startDate: '2026-07-01',
      endDate: '2026-10-31',
      targetCurrency: 'JPY',
      totalBudgetTarget: 500000,
      defaultFxRate: 0.22,
      status: 'active',
      template: 'japan_internship',
    });
    expect(jpTemplate.trip.fundingSources).toEqual([]);
    expect(jpTemplate.budgets.some((b) => b.isRecurring && b.categoryId === 'cat_dorm_rent')).toBe(
      true,
    );
    expect(listTripMonthKeys('2026-07-01', '2026-12-31').length).toBe(6);

    const metrics = calculateTripMetrics({
      trip: custom.trip,
      transactions: [
        {
          id: 'tx_cnx_pre',
          type: 'expense',
          transactionDate: '2026-07-20',
          receiptDate: '2026-07-20',
          amount: 2400,
          currency: 'THB',
          fxRate: 0.23,
          thbAmount: 2400,
          walletId: 'w_thb_bank',
          tripId: custom.trip.id,
          categoryId: 'cat_flights',
          merchant: 'Thai VietJet',
          note: '',
          tags: ['PreTripFlight'],
          reimbursementStatus: 'personal',
          createdAt: '2026-07-20T00:00:00Z',
          updatedAt: '2026-07-20T00:00:00Z',
          syncStatus: 'local',
        },
        {
          id: 'tx_cnx_food',
          type: 'expense',
          transactionDate: '2026-08-11',
          receiptDate: '2026-08-11',
          amount: 850,
          currency: 'THB',
          fxRate: 0.23,
          thbAmount: 850,
          walletId: 'w_thb_cash',
          tripId: custom.trip.id,
          categoryId: 'cat_food',
          merchant: 'Khao Soi Nimman',
          note: '',
          tags: ['NimmanDay'],
          reimbursementStatus: 'personal',
          createdAt: '2026-08-11T00:00:00Z',
          updatedAt: '2026-08-11T00:00:00Z',
          syncStatus: 'local',
        },
      ],
      budgets: custom.budgets,
      categories: DEFAULT_CATEGORIES,
      receipts: [],
      todayStr: '2026-08-11',
    });

    expect(metrics.totalDays).toBe(4);
    expect(metrics.elapsedDays).toBe(2);
    expect(metrics.remainingDays).toBe(2);
    expect(metrics.preTripSpentTarget).toBe(2400);
    expect(metrics.inTripSpentTarget).toBe(850);
    expect(metrics.inTripDailyAvgTarget).toBe(425);
    expect(metrics.sideTrips[0]?.tag).toBe('#NimmanDay');
  });

  it('validates, hashes, and verifies 4-6 digit PINs using salted SHA-256', async () => {
    expect(isValidPin('1234')).toBe(true);
    expect(isValidPin('009988')).toBe(true);
    expect(isValidPin('123')).toBe(false);
    expect(isValidPin('1234567')).toBe(false);
    expect(isValidPin('12ab')).toBe(false);

    const first = await hashPin('2468');
    const second = await hashPin('2468');
    expect(first.salt).not.toBe(second.salt);
    expect(first.hash).not.toBe(second.hash);
    expect(await verifyPin('2468', first.hash, first.salt)).toBe(true);
    expect(await verifyPin('9999', first.hash, first.salt)).toBe(false);
  });

  it('encrypts and decrypts .tlbackup archives with AES-256-GCM and rejects wrong passwords', async () => {
    const samplePayload = JSON.stringify({
      schemaVersion: 1,
      wallets: [],
      trips: [],
      categories: [],
      transactions: [{ id: 'tx_1', amount: 4800 }],
    });

    expect(isEncryptedBackupText(samplePayload)).toBe(false);

    const encrypted = await encryptBackupText(samplePayload, 'TokyoSecret#2026');
    expect(isEncryptedBackupText(encrypted)).toBe(true);

    const decrypted = await decryptBackupText(encrypted, 'TokyoSecret#2026');
    expect(decrypted).toBe(samplePayload);

    await expect(decryptBackupText(encrypted, 'WrongPassword')).rejects.toThrow();
  });

  it('simulates Best / Base / Worst trip scenarios cleanly without double counting converted or excluded drafts', () => {
    const { trip } = createJapanInternshipPreset('t_sim', '2026-06-01');
    // Preset has 201,000 THB total funding (120k + 200k JPY @ 0.23 + 35k), budget = 760,000 JPY
    const realTxs: Transaction[] = [
      {
        id: 'tx_actual_flight',
        type: 'expense',
        transactionDate: '2026-05-01',
        receiptDate: '2026-05-01',
        amount: 23000,
        currency: 'THB',
        fxRate: 0.23,
        thbAmount: 23000,
        walletId: 'w_thb_bank',
        tripId: trip.id,
        categoryId: 'cat_flights',
        merchant: 'ANA',
        note: '',
        tags: [],
        reimbursementStatus: 'personal',
        createdAt: '2026-05-01T00:00:00Z',
        updatedAt: '2026-05-01T00:00:00Z',
        syncStatus: 'local',
      },
    ];

    const drafts: PlannedExpenseItem[] = [
      {
        id: 'p_dorm',
        tripId: trip.id,
        title: 'Dorm 3m',
        categoryId: 'cat_dorm_rent',
        expensePhase: 'in_trip',
        currency: 'JPY',
        quantity: 3,
        bestUnitAmount: 45000,
        baseUnitAmount: 48000,
        worstUnitAmount: 50000,
        priority: 'essential',
        included: true,
        status: 'draft',
        tags: [],
        createdAt: '2026-05-02T00:00:00Z',
        updatedAt: '2026-05-02T00:00:00Z',
      },
      {
        id: 'p_fuji',
        tripId: trip.id,
        title: 'Mt Fuji Weekend',
        categoryId: 'cat_leisure',
        expensePhase: 'in_trip',
        currency: 'JPY',
        quantity: 1,
        bestUnitAmount: 15000,
        baseUnitAmount: 25000,
        worstUnitAmount: 40000,
        priority: 'optional',
        included: true,
        status: 'draft',
        tags: ['MtFuji'],
        createdAt: '2026-05-02T00:00:00Z',
        updatedAt: '2026-05-02T00:00:00Z',
      },
      {
        id: 'p_thb_ins',
        tripId: trip.id,
        title: 'Extra Gear THB',
        categoryId: 'cat_shopping',
        expensePhase: 'pre_trip',
        currency: 'THB',
        quantity: 2,
        bestUnitAmount: 1000,
        baseUnitAmount: 1500,
        worstUnitAmount: 2000,
        priority: 'essential',
        included: true,
        status: 'draft',
        tags: [],
        createdAt: '2026-05-02T00:00:00Z',
        updatedAt: '2026-05-02T00:00:00Z',
      },
      {
        id: 'p_excluded',
        tripId: trip.id,
        title: 'Excluded Item',
        categoryId: 'cat_shopping',
        expensePhase: 'in_trip',
        currency: 'JPY',
        quantity: 1,
        bestUnitAmount: 99999,
        baseUnitAmount: 99999,
        worstUnitAmount: 99999,
        priority: 'essential',
        included: false,
        status: 'draft',
        tags: [],
        createdAt: '2026-05-02T00:00:00Z',
        updatedAt: '2026-05-02T00:00:00Z',
      },
      {
        id: 'p_converted',
        tripId: trip.id,
        title: 'Already Converted',
        categoryId: 'cat_flights',
        expensePhase: 'pre_trip',
        currency: 'THB',
        quantity: 1,
        bestUnitAmount: 23000,
        baseUnitAmount: 23000,
        worstUnitAmount: 23000,
        priority: 'essential',
        included: true,
        status: 'converted',
        convertedTransactionId: 'tx_actual_flight',
        tags: [],
        createdAt: '2026-05-02T00:00:00Z',
        updatedAt: '2026-05-02T00:00:00Z',
      },
    ];

    expect(getItemScenarioAmount(drafts[0], 'base')).toBe(144000);

    const sim = calculateTripScenarioSimulation({
      trip,
      transactions: realTxs,
      plannedItems: drafts,
      includeActualSpent: true,
      includeOptionalInBest: false,
      fxOverrides: { best: 0.2, base: 0.23, worst: 0.25 },
      contingencyPct: 10,
    });

    // Actual: 23,000 THB / 0.23 = 100,000 JPY
    expect(sim.actualSpentTarget).toBe(100000);
    expect(sim.actualSpentThb).toBe(23000);

    // Best: p_dorm (135,000 JPY) + p_thb_ins (2,000 THB @ 0.20 = 10,000 JPY) ; p_fuji skipped!
    expect(sim.scenarios.best.draftTarget).toBe(145000);
    expect(sim.scenarios.best.draftThb).toBe(29000); // 135,000*0.2 + 2,000 = 29,000
    expect(sim.scenarios.best.projectedTotalTarget).toBe(245000);
    expect(sim.scenarios.best.vsBudgetDiffTarget).toBe(515000);

    // Base: p_dorm (144,000) + p_fuji (25,000) + p_thb_ins (3,000 THB @ 0.23 -> 13,043 JPY) = 182,043 JPY
    expect(sim.scenarios.base.draftTarget).toBe(182043);
    expect(sim.scenarios.base.projectedTotalTarget).toBe(282043);

    // Worst: p_dorm (150,000) + p_fuji (40,000) + p_thb_ins (4,000 THB @ 0.25 = 16,000 JPY) = 206,000 JPY
    // Contingency +10% = 20,600 JPY -> Total = 100,000 + 206,000 + 20,600 = 326,600 JPY
    expect(sim.scenarios.worst.draftTarget).toBe(206000);
    expect(sim.scenarios.worst.contingencyTarget).toBe(20600);
    expect(sim.scenarios.worst.projectedTotalTarget).toBe(326600);

    // Toggle includeActualSpent = false excludes the 100,000 JPY actual flight
    const draftOnlySim = calculateTripScenarioSimulation({
      trip,
      transactions: realTxs,
      plannedItems: drafts,
      includeActualSpent: false,
      includeOptionalInBest: true,
      contingencyPct: 0,
    });
    expect(draftOnlySim.scenarios.best.projectedTotalTarget).toBe(
      draftOnlySim.scenarios.best.draftTarget,
    );
    expect(draftOnlySim.scenarios.best.activeDraftCount).toBe(3);
  });

  it('detects iOS Safari and iPadOS desktop-mode browsers accurately', () => {
    expect(
      isIosWebBrowser({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
        platform: 'iPhone',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    expect(
      isIosWebBrowser({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    expect(
      isIosWebBrowser({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        platform: 'Win32',
        maxTouchPoints: 0,
      }),
    ).toBe(false);
    expect(
      isIosWebBrowser({
        userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36',
        platform: 'Linux armv81',
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });
});
