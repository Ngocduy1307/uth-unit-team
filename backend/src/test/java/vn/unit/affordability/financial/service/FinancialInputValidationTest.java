package vn.unit.affordability.financial.service;

import vn.unit.affordability.financial.dto.DebtRegisterItemInput;
import vn.unit.affordability.financial.enums.DeduplicationStatus;
import vn.unit.affordability.financial.enums.ExpenseCategory;
import vn.unit.affordability.financial.dto.ExpenseItemInput;
import vn.unit.affordability.financial.dto.FinancialInputValidationRequest;
import vn.unit.affordability.financial.enums.ObligationCategory;
import vn.unit.affordability.financial.dto.PayrollDeductionInput;
import vn.unit.affordability.financial.enums.PreDisbursementStatus;
import vn.unit.affordability.financial.dto.RepaymentInstallmentInput;
import vn.unit.affordability.financial.dto.RepaymentScheduleInput;
import vn.unit.affordability.financial.dto.ValidationReport;
import vn.unit.affordability.financial.enums.ValidationRuleCode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class FinancialInputValidationTest {

    private FinancialInputCompletenessValidator validator;

    @BeforeEach
    void setUp() {
        validator = new FinancialInputCompletenessValidator(
                new ExpenseValidationRule(),
                new DebtRegisterValidationRule(),
                new PayrollDeductionValidationRule(),
                new RepaymentScheduleValidationRule()
        );
    }

    private List<YearMonth> sixForecastMonths() {
        return List.of(
                YearMonth.of(2026, 12),
                YearMonth.of(2027, 1),
                YearMonth.of(2027, 2),
                YearMonth.of(2027, 3),
                YearMonth.of(2027, 4),
                YearMonth.of(2027, 5)
        );
    }

    private List<ExpenseItemInput> validExpenses(List<YearMonth> months, String amount) {
        List<ExpenseItemInput> items = new ArrayList<>();
        for (int i = 0; i < months.size(); i++) {
            items.add(ExpenseItemInput.builder()
                    .expenseId("EXP-" + (i + 1))
                    .category(ExpenseCategory.FOOD)
                    .period(months.get(i))
                    .declaredAmount(new BigDecimal(amount))
                    .householdSize(2)
                    .applicantShareRatio(BigDecimal.ONE)
                    .sourceRef("BUDGET-DOC-01#p1")
                    .reviewedByStaff(true)
                    .build());
        }
        return items;
    }

    private DebtRegisterItemInput validDebt(String id, String institution, String ref, String payment, int dueDay) {
        return DebtRegisterItemInput.builder()
                .debtId(id)
                .institutionName(institution)
                .accountOrContractRef(ref)
                .obligationCategory(ObligationCategory.INSTALLMENT_LOAN)
                .sourceRefs(List.of("CIC-2026-11", "DECL-01"))
                .monthlyPayment(new BigDecimal(payment))
                .outstandingBalance(new BigDecimal("30000000"))
                .maturityDate(LocalDate.of(2027, 12, 15))
                .dueDayOfMonth(dueDay)
                .currency("VND")
                .deduplicationStatus(DeduplicationStatus.CONSOLIDATED)
                .preDisbursementStatus(PreDisbursementStatus.NOT_APPLICABLE)
                .evidenceDate(LocalDate.of(2026, 11, 10))
                .build();
    }

    private RepaymentScheduleInput validSixMonthSchedule(int dueDay) {
        List<RepaymentInstallmentInput> rows = new ArrayList<>();
        LocalDate start = LocalDate.of(2026, 12, dueDay);
        for (int i = 0; i < 6; i++) {
            rows.add(RepaymentInstallmentInput.builder()
                    .installmentNumber(i + 1)
                    .dueDate(start.plusMonths(i))
                    .principal(new BigDecimal("4000000"))
                    .interest(new BigDecimal("900000"))
                    .mandatoryFee(new BigDecimal("100000"))
                    .optionalInsuranceFee(new BigDecimal("200000"))
                    .declaredRowTotal(new BigDecimal("5000000"))
                    .optionalInsuranceIncludedInRowTotal(false)
                    .build());
        }
        return RepaymentScheduleInput.builder()
                .scheduleId("SCH-001")
                .productVersion("UNSECURED-VND-V1")
                .currency("VND")
                .disbursementDate(LocalDate.of(2026, 12, 1))
                .proposedTermMonths(6)
                .declaredTotalScheduleAmount(new BigDecimal("30000000"))
                .installments(rows)
                .build();
    }

    @Test
    @DisplayName("Valid complete dossier passes with zero errors and zero warnings")
    void validCompleteDossier_passesCleanly() {
        List<YearMonth> months = sixForecastMonths();
        DebtRegisterItemInput payrollLoan = validDebt("L01", "Vietcombank", "CTR-001", "2000000", 28);

        PayrollDeductionInput deduction = PayrollDeductionInput.builder()
                .deductionId("PD-01")
                .linkedDebtId("L01")
                .period(YearMonth.of(2026, 10))
                .deductedAmount(new BigDecimal("2000000"))
                .verifiedByPayslip(true)
                .restoredToIncomeBeforeAdjustments(true)
                .countedInDebtRegister(true)
                .build();

        FinancialInputValidationRequest request = FinancialInputValidationRequest.builder()
                .dossierId("DOS-OK-01")
                .analysisDate(LocalDate.of(2026, 11, 19))
                .forecastMonths(months)
                .approvedLivingExpenseFloor(new BigDecimal("8000000"))
                .maxLiabilityEvidenceAgeDays(30)
                .salaryReceiptDayOfMonth(25)
                .expenses(validExpenses(months, "10000000"))
                .debtRegister(List.of(payrollLoan))
                .payrollDeductions(List.of(deduction))
                .repaymentSchedule(validSixMonthSchedule(28))
                .build();

        ValidationReport report = validator.validate(request);

        assertThat(report.isCanProceedToFormalCalculation()).isTrue();
        assertThat(report.getErrors()).isEmpty();
        assertThat(report.getWarnings()).isEmpty();
    }

    @Test
    @DisplayName("KAN-273/274: Missing declared expenses blocks calculation (cannot silently apply floor)")
    void missingDeclaredExpense_blocksWithError() {
        FinancialInputValidationRequest request = FinancialInputValidationRequest.builder()
                .dossierId("DOS-EXP-MISS")
                .analysisDate(LocalDate.of(2026, 11, 19))
                .forecastMonths(sixForecastMonths())
                .approvedLivingExpenseFloor(new BigDecimal("8000000"))
                .expenses(List.of())
                .debtRegister(List.of())
                .repaymentSchedule(validSixMonthSchedule(28))
                .build();

        ValidationReport report = validator.validate(request);

        assertThat(report.isCanProceedToFormalCalculation()).isFalse();
        assertThat(report.hasCode(ValidationRuleCode.MISSING_DECLARED_EXPENSE)).isTrue();
    }

    @Test
    @DisplayName("KAN-274: Invalid expense amount, category, period, and wrongfully excluded card living cost")
    void invalidExpenses_andCardLivingExpenseExcluded_emitErrors() {
        List<YearMonth> months = sixForecastMonths();
        List<ExpenseItemInput> badExpenses = List.of(
                ExpenseItemInput.builder()
                        .expenseId("EXP-BAD-1")
                        .category(null)
                        .period(YearMonth.of(2025, 1))
                        .declaredAmount(new BigDecimal("-500000"))
                        .householdSize(0)
                        .applicantShareRatio(new BigDecimal("1.5"))
                        .sourceRef("")
                        .reviewedByStaff(false)
                        .build(),
                ExpenseItemInput.builder()
                        .expenseId("EXP-CARD-EXCL")
                        .category(ExpenseCategory.CARD_LIVING_EXPENSE)
                        .period(months.get(0))
                        .declaredAmount(new BigDecimal("3000000"))
                        .householdSize(1)
                        .applicantShareRatio(BigDecimal.ONE)
                        .sourceRef("CARD-STMT-01")
                        .reviewedByStaff(true)
                        .cardFundedLivingExpense(true)
                        .excludedFromExpense(true)
                        .build()
        );

        ValidationReport report = validator.validate(FinancialInputValidationRequest.builder()
                .dossierId("DOS-EXP-BAD")
                .forecastMonths(months)
                .approvedLivingExpenseFloor(new BigDecimal("8000000"))
                .expenses(badExpenses)
                .repaymentSchedule(validSixMonthSchedule(28))
                .build());

        assertThat(report.isCanProceedToFormalCalculation()).isFalse();
        assertThat(report.hasCode(ValidationRuleCode.INVALID_EXPENSE_CATEGORY)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.INVALID_EXPENSE_PERIOD)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.INVALID_EXPENSE_AMOUNT)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.INVALID_HOUSEHOLD_SIZE)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.INVALID_APPLICANT_SHARE_RATIO)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.UNREVIEWED_EXPENSE_EVIDENCE)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.CARD_LIVING_EXPENSE_WRONGFULLY_EXCLUDED)).isTrue();
    }

    @Test
    @DisplayName("KAN-274 & KAN-277: Expense below floor and due day < salary day emit non-blocking WARNINGs")
    void expenseBelowFloor_andTimingGap_emitWarningsOnly() {
        List<YearMonth> months = sixForecastMonths();
        DebtRegisterItemInput debtDue23 = validDebt("L01", "ACB", "CTR-99", "2000000", 23);

        ValidationReport report = validator.validate(FinancialInputValidationRequest.builder()
                .dossierId("DOS-WARN-01")
                .analysisDate(LocalDate.of(2026, 11, 19))
                .forecastMonths(months)
                .approvedLivingExpenseFloor(new BigDecimal("8000000"))
                .maxLiabilityEvidenceAgeDays(30)
                .salaryReceiptDayOfMonth(26)
                .expenses(validExpenses(months, "7000000"))
                .debtRegister(List.of(debtDue23))
                .repaymentSchedule(validSixMonthSchedule(23))
                .build());

        assertThat(report.isCanProceedToFormalCalculation()).isTrue();
        assertThat(report.getErrors()).isEmpty();
        assertThat(report.hasCode(ValidationRuleCode.EXPENSE_BELOW_FLOOR_APPLIED)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.PAYMENT_BEFORE_SALARY_TIMING_GAP)).isTrue();
    }

    @Test
    @DisplayName("KAN-275: Detects duplicate debt, unresolved deduplication, stale CIC, arrears unknown, and >20 pilot limit")
    void debtRegisterViolations_blockCalculation() {
        List<YearMonth> months = sixForecastMonths();
        List<DebtRegisterItemInput> debts = new ArrayList<>();
        // Two duplicate debts sharing institution + category + contract ref
        debts.add(validDebt("D1", "Techcombank", "LOAN-777", "3000000", 28));
        debts.add(validDebt("D2", "Techcombank", "LOAN-777", "3000000", 28));
        // Unresolved deduplication + stale evidence + arrears with UNKNOWN pre-disbursement status
        debts.add(DebtRegisterItemInput.builder()
                .debtId("D3")
                .institutionName("VPBank")
                .obligationCategory(ObligationCategory.ARREARS)
                .sourceRefs(List.of("CIC-OLD"))
                .monthlyPayment(new BigDecimal("1500000"))
                .currency("VND")
                .deduplicationStatus(DeduplicationStatus.UNRESOLVED)
                .preDisbursementObligation(true)
                .preDisbursementStatus(PreDisbursementStatus.UNKNOWN)
                .cardSettlementForTrackedExpense(true)
                .evidenceDate(LocalDate.of(2026, 9, 1))
                .build());
        // Add 18 more distinct active obligations to exceed pilot cap of 20 (total 21)
        for (int i = 4; i <= 21; i++) {
            debts.add(validDebt("D" + i, "Bank-" + i, "REF-" + i, "500000", 28));
        }

        ValidationReport report = validator.validate(FinancialInputValidationRequest.builder()
                .dossierId("DOS-DEBT-BAD")
                .analysisDate(LocalDate.of(2026, 11, 19))
                .forecastMonths(months)
                .approvedLivingExpenseFloor(new BigDecimal("8000000"))
                .maxLiabilityEvidenceAgeDays(30)
                .expenses(validExpenses(months, "10000000"))
                .debtRegister(debts)
                .repaymentSchedule(validSixMonthSchedule(28))
                .build());

        assertThat(report.isCanProceedToFormalCalculation()).isFalse();
        assertThat(report.hasCode(ValidationRuleCode.POTENTIAL_DUPLICATE_OBLIGATION)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.UNRESOLVED_DEBT_DUPLICATION)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.UNRESOLVED_PRE_DISBURSEMENT_DEBT)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.CARD_SETTLEMENT_DOUBLE_COUNTED)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.STALE_LIABILITY_EVIDENCE)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.EXCEEDS_PILOT_OBLIGATION_LIMIT)).isTrue();
    }

    @Test
    @DisplayName("KAN-276: Payroll deduction double counting, omission, and unreconciled debt block calculation")
    void payrollDeductionViolations_blockCalculation() {
        List<YearMonth> months = sixForecastMonths();
        DebtRegisterItemInput debt = validDebt("L01", "BIDV", "CTR-L01", "2000000", 28);

        List<PayrollDeductionInput> badDeductions = List.of(
                // Double counted: NOT restored to I, yet counted in D
                PayrollDeductionInput.builder()
                        .deductionId("PD-DBL")
                        .linkedDebtId("L01")
                        .period(YearMonth.of(2026, 10))
                        .deductedAmount(new BigDecimal("2000000"))
                        .verifiedByPayslip(true)
                        .restoredToIncomeBeforeAdjustments(false)
                        .countedInDebtRegister(true)
                        .build(),
                // Omitted from D + unreconciled debtId
                PayrollDeductionInput.builder()
                        .deductionId("PD-UNREC")
                        .linkedDebtId("L999")
                        .period(YearMonth.of(2026, 10))
                        .deductedAmount(new BigDecimal("1000000"))
                        .verifiedByPayslip(false)
                        .restoredToIncomeBeforeAdjustments(true)
                        .countedInDebtRegister(false)
                        .build()
        );

        ValidationReport report = validator.validate(FinancialInputValidationRequest.builder()
                .dossierId("DOS-PD-BAD")
                .analysisDate(LocalDate.of(2026, 11, 19))
                .forecastMonths(months)
                .approvedLivingExpenseFloor(new BigDecimal("8000000"))
                .expenses(validExpenses(months, "10000000"))
                .debtRegister(List.of(debt))
                .payrollDeductions(badDeductions)
                .repaymentSchedule(validSixMonthSchedule(28))
                .build());

        assertThat(report.isCanProceedToFormalCalculation()).isFalse();
        assertThat(report.hasCode(ValidationRuleCode.PAYROLL_DEDUCTION_DOUBLE_COUNTED)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.PAYROLL_DEDUCTION_OMITTED_FROM_DEBT)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.UNRECONCILED_PAYROLL_DEDUCTION)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.UNVERIFIED_PAYROLL_DEDUCTION)).isTrue();
    }

    @Test
    @DisplayName("KAN-276: Repayment schedule P row total mismatch, schedule total mismatch, and bundled optional insurance")
    void repaymentScheduleViolations_blockCalculation() {
        List<YearMonth> months = sixForecastMonths();
        RepaymentInstallmentInput badRow = RepaymentInstallmentInput.builder()
                .installmentNumber(1)
                .dueDate(LocalDate.of(2026, 11, 20)) // Before disbursementDate 2026-12-01
                .principal(new BigDecimal("4000000"))
                .interest(new BigDecimal("900000"))
                .mandatoryFee(new BigDecimal("100000"))
                .optionalInsuranceFee(new BigDecimal("250000"))
                .declaredRowTotal(new BigDecimal("5250000")) // Mismatch & bundled optional insurance
                .optionalInsuranceIncludedInRowTotal(true)
                .build();

        RepaymentScheduleInput badSchedule = RepaymentScheduleInput.builder()
                .scheduleId("SCH-BAD")
                .productVersion("UNSECURED-VND-V1")
                .currency("VND")
                .disbursementDate(LocalDate.of(2026, 12, 1))
                .proposedTermMonths(6) // Only 1 row provided => count mismatch
                .declaredTotalScheduleAmount(new BigDecimal("99999999"))
                .installments(List.of(badRow))
                .build();

        ValidationReport report = validator.validate(FinancialInputValidationRequest.builder()
                .dossierId("DOS-SCH-BAD")
                .analysisDate(LocalDate.of(2026, 11, 19))
                .forecastMonths(months)
                .approvedLivingExpenseFloor(new BigDecimal("8000000"))
                .expenses(validExpenses(months, "10000000"))
                .repaymentSchedule(badSchedule)
                .build());

        assertThat(report.isCanProceedToFormalCalculation()).isFalse();
        assertThat(report.hasCode(ValidationRuleCode.INVALID_REPAYMENT_SCHEDULE_TERM)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.INVALID_INSTALLMENT_DUE_DATE)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.OPTIONAL_INSURANCE_INCLUDED_IN_MANDATORY_P)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.INSTALLMENT_ROW_TOTAL_MISMATCH)).isTrue();
        assertThat(report.hasCode(ValidationRuleCode.SCHEDULE_TOTAL_MISMATCH)).isTrue();
    }
}
