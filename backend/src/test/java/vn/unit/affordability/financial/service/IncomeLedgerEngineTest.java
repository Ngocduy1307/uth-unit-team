package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.enums.CreditClassification;
import vn.unit.affordability.financial.dto.IncomeCreditInput;
import vn.unit.affordability.financial.dto.IncomeLedgerRequest;
import vn.unit.affordability.financial.dto.IncomeLedgerResult;
import vn.unit.affordability.financial.enums.IncomeMonthStatus;
import vn.unit.affordability.financial.enums.IncomeRuleFlag;
import vn.unit.affordability.financial.dto.MonthlyIncomeLedgerEntry;
import vn.unit.affordability.financial.dto.PayrollSlipInput;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class IncomeLedgerEngineTest {

    private IncomeLedgerEngine engine;

    @BeforeEach
    void setUp() {
        engine = new IncomeLedgerEngine();
    }

    private IncomeCreditInput salaryCredit(
            String key, String accountId, YearMonth period, LocalDate date, String amount) {
        return IncomeCreditInput.builder()
                .transactionKey(key)
                .accountId(accountId)
                .earningPeriod(period)
                .receiptDate(date)
                .amount(new BigDecimal(amount))
                .currency("VND")
                .classification(CreditClassification.SALARY_CANDIDATE)
                .verifiedByStaff(true)
                .build();
    }

    private PayrollSlipInput payrollSlip(String key, YearMonth period, String netPay, String payrollDeduction) {
        return PayrollSlipInput.builder()
                .payrollKey(key)
                .employerName("UNIT Vietnam")
                .earningPeriod(period)
                .payDate(period.atDay(26))
                .netPayAmount(new BigDecimal(netPay))
                .verifiedPayrollLoanDeduction(new BigDecimal(payrollDeduction))
                .currency("VND")
                .verifiedByStaff(true)
                .build();
    }

    @Test
    @DisplayName("KAN-88 p. 2 Reference Case: Oct split salary 11M+12M, self-transfer 4M, bonus 1M, payroll loan 2M => N=25M; LOWEST_6=25M")
    void kan88OctoberSplitSalaryAndSixMonthLowest_matchesExactExpectedValues() {
        LocalDate analysisDate = LocalDate.of(2026, 11, 19);
        List<IncomeCreditInput> credits = new ArrayList<>();
        List<PayrollSlipInput> slips = new ArrayList<>();

        // Months 05..09/2026: clean 26M net salary each (24M bank + 2M payroll loan deduction)
        for (int m = 5; m <= 9; m++) {
            YearMonth ym = YearMonth.of(2026, m);
            credits.add(salaryCredit("TX-" + m, "00123456789", ym, ym.atDay(26), "24000000"));
            slips.add(payrollSlip("PAY-" + m, ym, "24000000", "2000000"));
        }

        // Month 10/2026 (exact KAN-88 p. 2 example):
        // Two split salary credits 11M + 12M = 23M, plus 4M self-transfer & 1M bonus => observed 28M, accepted 23M, excluded 5M
        // Verified payroll deduction L01 = 2M => pre-debt net income N_10 = 23M + 2M = 25M
        YearMonth oct = YearMonth.of(2026, 10);
        credits.add(salaryCredit("TX-10-A", "00123456789", oct, LocalDate.of(2026, 10, 15), "11000000"));
        credits.add(salaryCredit("TX-10-B", "00123456789", oct, LocalDate.of(2026, 10, 26), "12000000"));
        credits.add(IncomeCreditInput.builder()
                .transactionKey("TX-10-SELF")
                .accountId("00123456789")
                .earningPeriod(oct)
                .receiptDate(LocalDate.of(2026, 10, 20))
                .amount(new BigDecimal("4000000"))
                .currency("VND")
                .classification(CreditClassification.INTERNAL_TRANSFER)
                .description("LUONG THANG 10")
                .verifiedByStaff(true)
                .exclusionOrDecisionReason("Self transfer labeled salary")
                .build());
        credits.add(IncomeCreditInput.builder()
                .transactionKey("TX-10-BONUS")
                .accountId("00123456789")
                .earningPeriod(oct)
                .receiptDate(LocalDate.of(2026, 10, 28))
                .amount(new BigDecimal("1000000"))
                .currency("VND")
                .classification(CreditClassification.BONUS_13TH_MONTH)
                .verifiedByStaff(true)
                .admittedByApprovedRule(false)
                .build());
        slips.add(payrollSlip("PAY-10", oct, "23000000", "2000000"));

        // Boundary credit in Nov 2026 received before analysisDate (2026-11-19) -> kept outside 6-month totals
        credits.add(salaryCredit("TX-11-BOUNDARY", "00123456789",
                YearMonth.of(2026, 11), LocalDate.of(2026, 11, 15), "11000000"));

        IncomeLedgerResult result = engine.buildLedger(IncomeLedgerRequest.builder()
                .dossierId("DOS-KAN88")
                .analysisDate(analysisDate)
                .credits(credits)
                .payrollSlips(slips)
                .build());

        assertThat(result.getSixMonthWindow()).containsExactly(
                YearMonth.of(2026, 5), YearMonth.of(2026, 6), YearMonth.of(2026, 7),
                YearMonth.of(2026, 8), YearMonth.of(2026, 9), YearMonth.of(2026, 10));
        assertThat(result.isLedgerReady()).isTrue();
        assertThat(result.getProjectedLowestSixIncome()).isEqualByComparingTo("25000000");
        assertThat(result.getBoundaryCredits()).hasSize(1);
        assertThat(result.getBoundaryCredits().get(0).getTransactionKey()).isEqualTo("TX-11-BOUNDARY");

        MonthlyIncomeLedgerEntry octEntry = result.getMonthlyEntries().get(5);
        assertThat(octEntry.getObservedTotal()).isEqualByComparingTo("28000000");
        assertThat(octEntry.getAcceptedSalary()).isEqualByComparingTo("23000000");
        assertThat(octEntry.getVerifiedPayrollLoanDeduction()).isEqualByComparingTo("2000000");
        assertThat(octEntry.getPreDebtNetIncome()).isEqualByComparingTo("25000000");
        assertThat(octEntry.getExcludedTotal()).isEqualByComparingTo("5000000");
        assertThat(octEntry.getStatus()).isEqualTo(IncomeMonthStatus.COMPLETE);
    }

    @Test
    @DisplayName("INC 07: Missing historical month stays MISSING_UNKNOWN and blocks LOWEST_6 projection (no inflation)")
    void missingHistoricalMonth_blocksLedgerWithoutAveragingPositiveMonths() {
        LocalDate analysisDate = LocalDate.of(2026, 11, 19);
        List<IncomeCreditInput> credits = new ArrayList<>();
        List<PayrollSlipInput> slips = new ArrayList<>();

        // Only 5 months provided (missing 2026-07)
        for (int m : List.of(5, 6, 8, 9, 10)) {
            YearMonth ym = YearMonth.of(2026, m);
            credits.add(salaryCredit("TX-" + m, "ACC-01", ym, ym.atDay(25), "25000000"));
            slips.add(payrollSlip("PAY-" + m, ym, "25000000", "0"));
        }

        IncomeLedgerResult result = engine.buildLedger(IncomeLedgerRequest.builder()
                .dossierId("DOS-MISS-MONTH")
                .analysisDate(analysisDate)
                .credits(credits)
                .payrollSlips(slips)
                .build());

        assertThat(result.isLedgerReady()).isFalse();
        assertThat(result.getProjectedLowestSixIncome()).isNull();
        assertThat(result.getFlags()).contains(IncomeRuleFlag.MISSING_HISTORICAL_MONTH);
        assertThat(result.getMonthlyEntries().get(2).getStatus()).isEqualTo(IncomeMonthStatus.MISSING_UNKNOWN);
        assertThat(result.getMonthlyEntries().get(2).getPreDebtNetIncome()).isNull();
    }

    @Test
    @DisplayName("INC 03, INC 04, INC 05, INC 06: Detects duplicate key, low-confidence OCR, unknown credit, future credit, and >3 accounts")
    void edgeCases_duplicateKeysLowConfidenceUnknownAndPilotLimits_areFlagged() {
        LocalDate analysisDate = LocalDate.of(2026, 11, 19);
        YearMonth oct = YearMonth.of(2026, 10);

        List<IncomeCreditInput> credits = List.of(
                salaryCredit("DUP-TX", "ACC-1", oct, LocalDate.of(2026, 10, 25), "10000000"),
                salaryCredit("DUP-TX", "ACC-2", oct, LocalDate.of(2026, 10, 25), "10000000"),
                IncomeCreditInput.builder()
                        .transactionKey("LOW-OCR")
                        .accountId("ACC-3")
                        .earningPeriod(oct)
                        .receiptDate(LocalDate.of(2026, 10, 26))
                        .amount(new BigDecimal("5000000"))
                        .currency("VND")
                        .classification(CreditClassification.SALARY_CANDIDATE)
                        .extractionConfidence(new BigDecimal("0.60"))
                        .verifiedByStaff(false)
                        .build(),
                IncomeCreditInput.builder()
                        .transactionKey("UNK-TX")
                        .accountId("ACC-4") // 4th distinct account => exceeds pilot limit of 3
                        .earningPeriod(oct)
                        .receiptDate(LocalDate.of(2026, 10, 27))
                        .amount(new BigDecimal("3000000"))
                        .currency("VND")
                        .classification(CreditClassification.UNKNOWN)
                        .verifiedByStaff(true)
                        .build(),
                salaryCredit("FUTURE-TX", "ACC-1", YearMonth.of(2026, 11), LocalDate.of(2026, 11, 28), "25000000")
        );

        IncomeLedgerResult result = engine.buildLedger(IncomeLedgerRequest.builder()
                .dossierId("DOS-EDGE")
                .analysisDate(analysisDate)
                .credits(credits)
                .payrollSlips(List.of(payrollSlip("PAY-10", oct, "20000000", "0")))
                .build());

        assertThat(result.isLedgerReady()).isFalse();
        assertThat(result.getFlags()).contains(
                IncomeRuleFlag.EXCEEDS_PILOT_ACCOUNT_LIMIT,
                IncomeRuleFlag.DUPLICATE_TRANSACTION_KEY,
                IncomeRuleFlag.LOW_CONFIDENCE_OCR_UNRESOLVED,
                IncomeRuleFlag.UNKNOWN_CREDIT_REQUIRES_REVIEW,
                IncomeRuleFlag.FUTURE_CREDIT_IGNORED,
                IncomeRuleFlag.AMBIGUOUS_PAYROLL_MATCH
        );
    }
}
