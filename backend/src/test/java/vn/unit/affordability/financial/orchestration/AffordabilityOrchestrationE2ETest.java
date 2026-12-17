package vn.unit.affordability.financial.orchestration;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import vn.unit.affordability.financial.engine.AffordabilityCalculationEngine;
import vn.unit.affordability.financial.engine.PolicyOutcome;
import vn.unit.affordability.financial.engine.PolicyParameters;
import vn.unit.affordability.financial.engine.ScenarioType;
import vn.unit.affordability.financial.engine.VndRoundingMode;
import vn.unit.affordability.financial.income.CreditClassification;
import vn.unit.affordability.financial.income.IncomeCreditInput;
import vn.unit.affordability.financial.income.IncomeLedgerEngine;
import vn.unit.affordability.financial.income.PayrollSlipInput;
import vn.unit.affordability.financial.validator.DebtRegisterItemInput;
import vn.unit.affordability.financial.validator.DebtRegisterValidationRule;
import vn.unit.affordability.financial.validator.DeduplicationStatus;
import vn.unit.affordability.financial.validator.ExpenseCategory;
import vn.unit.affordability.financial.validator.ExpenseItemInput;
import vn.unit.affordability.financial.validator.ExpenseValidationRule;
import vn.unit.affordability.financial.validator.FinancialInputCompletenessValidator;
import vn.unit.affordability.financial.validator.ObligationCategory;
import vn.unit.affordability.financial.validator.PayrollDeductionInput;
import vn.unit.affordability.financial.validator.PayrollDeductionValidationRule;
import vn.unit.affordability.financial.validator.PreDisbursementStatus;
import vn.unit.affordability.financial.validator.RepaymentInstallmentInput;
import vn.unit.affordability.financial.validator.RepaymentScheduleInput;
import vn.unit.affordability.financial.validator.RepaymentScheduleValidationRule;
import vn.unit.affordability.shared.exception.BusinessValidationException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class AffordabilityOrchestrationE2ETest {

    private AffordabilityCalculationOrchestrator orchestrator;

    @BeforeEach
    void setUp() {
        InputFingerprintService fingerprintService = new InputFingerprintService();
        PolicyFreezeService policyFreezeService = new PolicyFreezeService(fingerprintService);
        FinancialInputCompletenessValidator validator = new FinancialInputCompletenessValidator(
                new ExpenseValidationRule(),
                new DebtRegisterValidationRule(),
                new PayrollDeductionValidationRule(),
                new RepaymentScheduleValidationRule()
        );
        orchestrator = new AffordabilityCalculationOrchestrator(
                new IncomeLedgerEngine(),
                validator,
                new AffordabilityCalculationEngine(),
                fingerprintService,
                policyFreezeService
        );
    }

    private FullAffordabilityEvaluationRequest buildRfpReferenceE2ERequest(
            String dossierId, String policyVersion, String existingDebtAmount) {

        LocalDate analysisDate = LocalDate.of(2026, 11, 19);
        List<YearMonth> forecastMonths = List.of(
                YearMonth.of(2026, 12), YearMonth.of(2027, 1), YearMonth.of(2027, 2),
                YearMonth.of(2027, 3), YearMonth.of(2027, 4), YearMonth.of(2027, 5)
        );

        // 6-month income history (KAN-88 p. 2): months 05..09 = 26M, month 10 split 11M+12M + 2M L01 = 25M => LOWEST_6 = 25M
        List<IncomeCreditInput> credits = new ArrayList<>();
        List<PayrollSlipInput> slips = new ArrayList<>();
        for (int m = 5; m <= 9; m++) {
            YearMonth ym = YearMonth.of(2026, m);
            credits.add(IncomeCreditInput.builder()
                    .transactionKey("TX-" + m).accountId("00123456789").earningPeriod(ym)
                    .receiptDate(ym.atDay(26)).amount(new BigDecimal("24000000")).currency("VND")
                    .classification(CreditClassification.SALARY_CANDIDATE).verifiedByStaff(true).build());
            slips.add(PayrollSlipInput.builder()
                    .payrollKey("PAY-" + m).employerName("UNIT Vietnam").earningPeriod(ym)
                    .payDate(ym.atDay(26)).netPayAmount(new BigDecimal("24000000"))
                    .verifiedPayrollLoanDeduction(new BigDecimal("2000000")).currency("VND")
                    .verifiedByStaff(true).build());
        }
        YearMonth oct = YearMonth.of(2026, 10);
        credits.add(IncomeCreditInput.builder()
                .transactionKey("TX-10-A").accountId("00123456789").earningPeriod(oct)
                .receiptDate(LocalDate.of(2026, 10, 15)).amount(new BigDecimal("11000000")).currency("VND")
                .classification(CreditClassification.SALARY_CANDIDATE).verifiedByStaff(true).build());
        credits.add(IncomeCreditInput.builder()
                .transactionKey("TX-10-B").accountId("00123456789").earningPeriod(oct)
                .receiptDate(LocalDate.of(2026, 10, 26)).amount(new BigDecimal("12000000")).currency("VND")
                .classification(CreditClassification.SALARY_CANDIDATE).verifiedByStaff(true).build());
        credits.add(IncomeCreditInput.builder()
                .transactionKey("TX-10-SELF").accountId("00123456789").earningPeriod(oct)
                .receiptDate(LocalDate.of(2026, 10, 20)).amount(new BigDecimal("4000000")).currency("VND")
                .classification(CreditClassification.INTERNAL_TRANSFER).verifiedByStaff(true).build());
        credits.add(IncomeCreditInput.builder()
                .transactionKey("TX-10-BONUS").accountId("00123456789").earningPeriod(oct)
                .receiptDate(LocalDate.of(2026, 10, 28)).amount(new BigDecimal("1000000")).currency("VND")
                .classification(CreditClassification.BONUS_13TH_MONTH).verifiedByStaff(true).build());
        slips.add(PayrollSlipInput.builder()
                .payrollKey("PAY-10").employerName("UNIT Vietnam").earningPeriod(oct)
                .payDate(LocalDate.of(2026, 10, 26)).netPayAmount(new BigDecimal("23000000"))
                .verifiedPayrollLoanDeduction(new BigDecimal("2000000")).currency("VND")
                .verifiedByStaff(true).build());

        // Reviewed living expenses = 10M/month
        List<ExpenseItemInput> expenses = new ArrayList<>();
        for (int i = 0; i < forecastMonths.size(); i++) {
            expenses.add(ExpenseItemInput.builder()
                    .expenseId("EXP-" + (i + 1)).category(ExpenseCategory.FOOD)
                    .period(forecastMonths.get(i)).declaredAmount(new BigDecimal("10000000"))
                    .householdSize(2).applicantShareRatio(BigDecimal.ONE)
                    .sourceRef("BUDGET-01#p1").reviewedByStaff(true).build());
        }

        // Consolidated existing debt D = 3M/month (including L01 payroll loan)
        DebtRegisterItemInput debt = DebtRegisterItemInput.builder()
                .debtId("L01").institutionName("Vietcombank").accountOrContractRef("CTR-L01")
                .obligationCategory(ObligationCategory.PAYROLL_LOAN)
                .sourceRefs(List.of("CIC-2026-11", "PAYSLIP-10"))
                .monthlyPayment(new BigDecimal(existingDebtAmount))
                .outstandingBalance(new BigDecimal("36000000"))
                .maturityDate(LocalDate.of(2027, 12, 28))
                .dueDayOfMonth(28).currency("VND")
                .deduplicationStatus(DeduplicationStatus.CONSOLIDATED)
                .preDisbursementStatus(PreDisbursementStatus.NOT_APPLICABLE)
                .payrollDeducted(true).evidenceDate(LocalDate.of(2026, 11, 10)).build();

        PayrollDeductionInput deduction = PayrollDeductionInput.builder()
                .deductionId("PD-L01").linkedDebtId("L01").period(oct)
                .deductedAmount(new BigDecimal("2000000")).verifiedByPayslip(true)
                .restoredToIncomeBeforeAdjustments(true).countedInDebtRegister(true).build();

        // Bank-supplied 6-month repayment schedule P = 5M/month
        List<RepaymentInstallmentInput> installments = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            installments.add(RepaymentInstallmentInput.builder()
                    .installmentNumber(i + 1)
                    .dueDate(LocalDate.of(2026, 12, 28).plusMonths(i))
                    .principal(new BigDecimal("4000000"))
                    .interest(new BigDecimal("900000"))
                    .mandatoryFee(new BigDecimal("100000"))
                    .optionalInsuranceFee(new BigDecimal("150000"))
                    .declaredRowTotal(new BigDecimal("5000000"))
                    .optionalInsuranceIncludedInRowTotal(false)
                    .build());
        }
        RepaymentScheduleInput schedule = RepaymentScheduleInput.builder()
                .scheduleId("SCH-01").productVersion("UNSECURED-VND-V1").currency("VND")
                .disbursementDate(LocalDate.of(2026, 12, 1)).proposedTermMonths(6)
                .declaredTotalScheduleAmount(new BigDecimal("30000000")).installments(installments).build();

        PolicyParameters policy = PolicyParameters.builder()
                .policyVersion(policyVersion)
                .productVersion("UNSECURED-VND-V1")
                .effectiveFrom(LocalDate.of(2026, 1, 1))
                .effectiveTo(LocalDate.of(2026, 12, 31))
                .minResidual(new BigDecimal("1000000"))
                .maxRatio(new BigDecimal("0.40"))
                .stressIncomeReductionRate(new BigDecimal("0.20"))
                .stressExpenseIncreaseRate(new BigDecimal("0.10"))
                .floorLivingExpense(new BigDecimal("8000000"))
                .vndRoundingMode(VndRoundingMode.HALF_UP)
                .requiredScenarios(EnumSet.allOf(ScenarioType.class))
                .build();

        return FullAffordabilityEvaluationRequest.builder()
                .dossierId(dossierId)
                .analysisDate(analysisDate)
                .currency("VND")
                .proposedTermMonths(6)
                .policy(policy)
                .forecastMonths(forecastMonths)
                .maxLiabilityEvidenceAgeDays(30)
                .salaryReceiptDayOfMonth(26)
                .incomeCredits(credits)
                .payrollSlips(slips)
                .expenses(expenses)
                .debtRegister(List.of(debt))
                .payrollDeductions(List.of(deduction))
                .repaymentSchedule(schedule)
                .actorId("maker01")
                .changeReason("Initial evaluation")
                .build();
    }

    @Test
    @DisplayName("KAN-362/364/366 E2E: Normalized Data/AI credits + Validator + Calculation Engine match RFP Annex E & idempotent replay")
    void fullE2EPipeline_matchesRfpAnnexEAndSupportsIdempotentReplay() {
        FullAffordabilityEvaluationRequest req = buildRfpReferenceE2ERequest("DOS-E2E-1", "POL-V1.0", "3000000");

        VersionedCalculationSnapshot v1 = orchestrator.evaluateAndVersion(req);

        assertThat(v1.getAnalysisVersion()).isEqualTo(1);
        assertThat(v1.getLifecycleState()).isEqualTo(SnapshotLifecycleState.ACTIVE);
        assertThat(v1.isReplayedFromCache()).isFalse();
        assertThat(v1.getInputHash()).hasSize(64);
        assertThat(v1.getCalculationRunId()).hasSize(64);
        assertThat(v1.getIncomeLedgerResult().getProjectedLowestSixIncome()).isEqualByComparingTo("25000000");
        assertThat(v1.getValidationReport().isCanProceedToFormalCalculation()).isTrue();

        // Exact RFP Annex E p. 24 results: Baseline R=7M Q=32%, Stress1 R=2M Q=40%, Stress2 R=1M Q=40%
        assertThat(v1.getCalculationResult().getPolicyOutcome()).isEqualTo(PolicyOutcome.POLICY_MET);
        assertThat(v1.getCalculationResult().getScenario(ScenarioType.BASELINE).getMinResidual())
                .isEqualByComparingTo("7000000");
        assertThat(v1.getCalculationResult().getScenario(ScenarioType.BASELINE).getMaxRatio()
                .toDecimal(4, RoundingMode.HALF_UP)).isEqualByComparingTo("0.3200");
        assertThat(v1.getCalculationResult().getScenario(ScenarioType.STRESS_1).getMinResidual())
                .isEqualByComparingTo("2000000");
        assertThat(v1.getCalculationResult().getScenario(ScenarioType.STRESS_2).getMinResidual())
                .isEqualByComparingTo("1000000");

        // Idempotent replay with identical input returns exact stored snapshot
        VersionedCalculationSnapshot replayed = orchestrator.evaluateAndVersion(req);
        assertThat(replayed.isReplayedFromCache()).isTrue();
        assertThat(replayed.getInputSnapshotId()).isEqualTo(v1.getInputSnapshotId());
        assertThat(replayed.getCalculationRunId()).isEqualTo(v1.getCalculationRunId());
    }

    @Test
    @DisplayName("KAN-364: Different input content with same requestedAnalysisVersion throws VERSION_CONFLICT")
    void sameVersionDifferentInputHash_throwsVersionConflict() {
        FullAffordabilityEvaluationRequest v1Req = buildRfpReferenceE2ERequest("DOS-CONF-1", "POL-V1.0", "3000000");
        orchestrator.evaluateAndVersion(v1Req);

        FullAffordabilityEvaluationRequest tamperedV1 = buildRfpReferenceE2ERequest("DOS-CONF-1", "POL-V1.0", "4000000")
                .toBuilder().requestedAnalysisVersion(1).build();

        assertThatThrownBy(() -> orchestrator.evaluateAndVersion(tamperedV1))
                .isInstanceOf(VersionConflictException.class)
                .hasMessageContaining("VERSION_CONFLICT");
    }

    @Test
    @DisplayName("KAN-365 & KAN-363: Maker submit freezes policy_version; Reopen supersedes v1 and auto-recalculates v2")
    void makerSubmitFreezesPolicy_andReopenSupersedesAndRecalculates() {
        FullAffordabilityEvaluationRequest v1Req = buildRfpReferenceE2ERequest("DOS-FREEZE-1", "POL-V1.0", "3000000");
        orchestrator.evaluateAndVersion(v1Req);

        // Maker submits => policy_version POL-V1.0 is frozen
        VersionedCalculationSnapshot frozenV1 = orchestrator.freezePolicyOnMakerSubmit("DOS-FREEZE-1", "maker01");
        assertThat(frozenV1.getLifecycleState()).isEqualTo(SnapshotLifecycleState.FROZEN);
        assertThat(frozenV1.getFrozenPolicy()).isNotNull();
        assertThat(frozenV1.getFrozenPolicy().getPolicyVersion()).isEqualTo("POL-V1.0");
        assertThat(frozenV1.getFrozenPolicy().getSubmittedBy()).isEqualTo("maker01");

        // Direct evaluation with modified debt while FROZEN is blocked
        FullAffordabilityEvaluationRequest modifiedReq =
                buildRfpReferenceE2ERequest("DOS-FREEZE-1", "POL-V2.0", "4000000");
        assertThatThrownBy(() -> orchestrator.evaluateAndVersion(modifiedReq))
                .isInstanceOf(VersionConflictException.class);

        // Checker reopens dossier with updated debt (4M) & policy (POL-V2.0) => v1 SUPERSEDED, v2 ACTIVE
        VersionedCalculationSnapshot v2 = orchestrator.reopenAndRecalculate(
                "DOS-FREEZE-1", modifiedReq, "checker01", "Additional 1M CIC obligation discovered");

        assertThat(v2.getAnalysisVersion()).isEqualTo(2);
        assertThat(v2.getLifecycleState()).isEqualTo(SnapshotLifecycleState.ACTIVE);
        assertThat(v2.getPolicyVersion()).isEqualTo("POL-V2.0");
        assertThat(v2.getInputHash()).isNotEqualTo(frozenV1.getInputHash());
        // With D=4M instead of 3M: Baseline R = 25 - 10 - 4 - 5 = 6M; Stress 2 R = 20 - 11 - 4 - 5 = 0 (< 1M floor => EXCEPTION)
        assertThat(v2.getCalculationResult().getScenario(ScenarioType.BASELINE).getMinResidual())
                .isEqualByComparingTo("6000000");
        assertThat(v2.getCalculationResult().getPolicyOutcome()).isEqualTo(PolicyOutcome.POLICY_EXCEPTION);

        // Historical v1 preserved as SUPERSEDED
        List<VersionedCalculationSnapshot> history = orchestrator.getVersionHistory("DOS-FREEZE-1");
        assertThat(history).hasSize(2);
        assertThat(history.get(0).getLifecycleState()).isEqualTo(SnapshotLifecycleState.SUPERSEDED);
        assertThat(history.get(1).getLifecycleState()).isEqualTo(SnapshotLifecycleState.ACTIVE);
    }

    @Test
    @DisplayName("KAN-362 & AFF 01: Incomplete income evidence blocks formal calculation and rejects Maker submit freeze")
    void incompleteEvidence_blocksFormalCalculationAndRejectsFreeze() {
        FullAffordabilityEvaluationRequest incomplete = buildRfpReferenceE2ERequest("DOS-BLOCK-1", "POL-V1.0", "3000000")
                .toBuilder()
                .incomeCredits(List.of())
                .payrollSlips(List.of())
                .build();

        VersionedCalculationSnapshot blocked = orchestrator.evaluateAndVersion(incomplete);

        assertThat(blocked.getIncomeLedgerResult().isLedgerReady()).isFalse();
        assertThat(blocked.getCalculationResult().getPolicyOutcome()).isEqualTo(PolicyOutcome.INSUFFICIENT_EVIDENCE);

        assertThatThrownBy(() -> orchestrator.freezePolicyOnMakerSubmit("DOS-BLOCK-1", "maker01"))
                .isInstanceOf(BusinessValidationException.class)
                .hasMessageContaining("INSUFFICIENT_EVIDENCE");
    }
}
