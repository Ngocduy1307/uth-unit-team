package vn.unit.affordability.financial.explanation;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import vn.unit.affordability.financial.engine.AffordabilityCalculationEngine;
import vn.unit.affordability.financial.engine.PolicyOutcome;
import vn.unit.affordability.financial.engine.PolicyParameters;
import vn.unit.affordability.financial.engine.ScenarioType;
import vn.unit.affordability.financial.engine.VndRoundingMode;
import vn.unit.affordability.financial.income.CreditClassification;
import vn.unit.affordability.financial.income.IncomeCreditInput;
import vn.unit.affordability.financial.income.IncomeLedgerEngine;
import vn.unit.affordability.financial.income.PayrollSlipInput;
import vn.unit.affordability.financial.orchestration.AffordabilityCalculationOrchestrator;
import vn.unit.affordability.financial.orchestration.FinancialBusinessExceptionHandler;
import vn.unit.affordability.financial.orchestration.FullAffordabilityEvaluationRequest;
import vn.unit.affordability.financial.orchestration.InputFingerprintService;
import vn.unit.affordability.financial.orchestration.PolicyFreezeService;
import vn.unit.affordability.financial.orchestration.VersionConflictException;
import vn.unit.affordability.financial.orchestration.VersionedCalculationSnapshot;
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
import vn.unit.affordability.shared.dto.ApiResponse;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class TemplateExplanationAndGateTest {

    private AffordabilityCalculationOrchestrator orchestrator;
    private FormalCalculationGate gate;
    private TemplateExplanationGenerator generator;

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
        gate = new FormalCalculationGate();
        generator = new TemplateExplanationGenerator(gate);
    }

    private FullAffordabilityEvaluationRequest completeRfpRequest(String dossierId) {
        LocalDate analysisDate = LocalDate.of(2026, 11, 19);
        List<YearMonth> forecastMonths = List.of(
                YearMonth.of(2026, 12), YearMonth.of(2027, 1), YearMonth.of(2027, 2),
                YearMonth.of(2027, 3), YearMonth.of(2027, 4), YearMonth.of(2027, 5)
        );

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
                .classification(CreditClassification.INTERNAL_TRANSFER).verifiedByStaff(true)
                .exclusionOrDecisionReason("Self transfer labeled salary").build());
        credits.add(IncomeCreditInput.builder()
                .transactionKey("TX-10-BONUS").accountId("00123456789").earningPeriod(oct)
                .receiptDate(LocalDate.of(2026, 10, 28)).amount(new BigDecimal("1000000")).currency("VND")
                .classification(CreditClassification.BONUS_13TH_MONTH).verifiedByStaff(true).build());
        slips.add(PayrollSlipInput.builder()
                .payrollKey("PAY-10").employerName("UNIT Vietnam").earningPeriod(oct)
                .payDate(LocalDate.of(2026, 10, 26)).netPayAmount(new BigDecimal("23000000"))
                .verifiedPayrollLoanDeduction(new BigDecimal("2000000")).currency("VND")
                .verifiedByStaff(true).build());

        List<ExpenseItemInput> expenses = new ArrayList<>();
        for (int i = 0; i < forecastMonths.size(); i++) {
            expenses.add(ExpenseItemInput.builder()
                    .expenseId("EXP-" + (i + 1)).category(ExpenseCategory.FOOD)
                    .period(forecastMonths.get(i)).declaredAmount(new BigDecimal("10000000"))
                    .householdSize(2).applicantShareRatio(BigDecimal.ONE)
                    .sourceRef("BUDGET-01#p1").reviewedByStaff(true).build());
        }

        DebtRegisterItemInput debt = DebtRegisterItemInput.builder()
                .debtId("L01").institutionName("Vietcombank").accountOrContractRef("CTR-L01")
                .obligationCategory(ObligationCategory.PAYROLL_LOAN)
                .sourceRefs(List.of("CIC-2026-11", "PAYSLIP-10"))
                .monthlyPayment(new BigDecimal("3000000"))
                .outstandingBalance(new BigDecimal("36000000"))
                .maturityDate(LocalDate.of(2027, 12, 28))
                .dueDayOfMonth(23).currency("VND") // Due 23 < salary 26 => timing gap warning
                .deduplicationStatus(DeduplicationStatus.CONSOLIDATED)
                .preDisbursementStatus(PreDisbursementStatus.NOT_APPLICABLE)
                .payrollDeducted(true).evidenceDate(LocalDate.of(2026, 11, 10)).build();

        PayrollDeductionInput deduction = PayrollDeductionInput.builder()
                .deductionId("PD-L01").linkedDebtId("L01").period(oct)
                .deductedAmount(new BigDecimal("2000000")).verifiedByPayslip(true)
                .restoredToIncomeBeforeAdjustments(true).countedInDebtRegister(true).build();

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
                .policyVersion("POL-V1.0")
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
    @DisplayName("KAN-415 & KAN-416: Template explanation binds strictly to pinned snapshot with Income Bridge, Exclusions, Gaps & Narrative")
    void completeSnapshot_generatesExactTemplateExplanationWithoutInference() {
        VersionedCalculationSnapshot snapshot = orchestrator.evaluateAndVersion(completeRfpRequest("DOS-EXPL-1"));

        FormalCalculationGateResult gateResult = gate.evaluateGate(snapshot);
        assertThat(gateResult.isFormalReleaseAllowed()).isTrue();
        assertThat(gateResult.isProvisionalOnly()).isFalse();
        assertThat(gateResult.getDecision()).isEqualTo(GateDecision.ALLOW_CHECKER_REVIEW);
        assertThat(gateResult.getAdvisoryWarnings()).isNotEmpty(); // Due day 23 < salary day 26

        TemplateExplanationReport report = generator.generate(snapshot);

        assertThat(report.getTemplateVersion()).isEqualTo(TemplateExplanationGenerator.TEMPLATE_VERSION);
        assertThat(report.getInputHash()).isEqualTo(snapshot.getInputHash());
        assertThat(report.getCalculationRunId()).isEqualTo(snapshot.getCalculationRunId());
        assertThat(report.getPolicyOutcome()).isEqualTo(PolicyOutcome.POLICY_MET);

        assertThat(report.getIncomeBridgeSection())
                .contains("28,000,000 VND")
                .contains("23,000,000 VND")
                .contains("2,000,000 VND")
                .contains("25,000,000 VND");
        assertThat(report.getExcludedItemsSection())
                .contains("Self transfer labeled salary")
                .contains("TX-10-BONUS");
        assertThat(report.getLiabilityAndEvidenceGapsSection())
                .contains("PAYMENT_BEFORE_SALARY_TIMING_GAP");
        assertThat(report.getScenarioNarrativeSection())
                .contains("7,000,000 VND")
                .contains("32.00%")
                .contains("2,000,000 VND")
                .contains("1,000,000 VND")
                .contains("40.00%");
        assertThat(report.getComplianceNotice())
                .contains("KHÔNG phải là quyết định phê duyệt hay từ chối cấp tín dụng");
        assertThat(report.getRenderedNarrative())
                .contains(snapshot.getInputHash())
                .contains(snapshot.getCalculationRunId());
    }

    @Test
    @DisplayName("KAN-417: Missing material income and expense data blocks formal release and produces HOLD narrative")
    void missingMaterialData_blocksFormalReleaseAndGeneratesHoldReport() {
        FullAffordabilityEvaluationRequest blockedReq = completeRfpRequest("DOS-EXPL-BLOCK")
                .toBuilder()
                .incomeCredits(List.of())
                .payrollSlips(List.of())
                .expenses(List.of())
                .build();

        VersionedCalculationSnapshot snapshot = orchestrator.evaluateAndVersion(blockedReq);
        FormalCalculationGateResult gateResult = gate.evaluateGate(snapshot);

        assertThat(gateResult.isFormalReleaseAllowed()).isFalse();
        assertThat(gateResult.isProvisionalOnly()).isTrue();
        assertThat(gateResult.getDecision()).isEqualTo(GateDecision.HOLD_INSUFFICIENT_EVIDENCE);
        assertThat(gateResult.getBlockedReasons())
                .extracting(BlockedReasonItem::getDomain)
                .contains("INCOME_LEDGER", "EXPENSE");

        TemplateExplanationReport report = generator.generate(snapshot);
        assertThat(report.getGateDecision()).isEqualTo(GateDecision.HOLD_INSUFFICIENT_EVIDENCE);
        assertThat(report.getScenarioNarrativeSection()).contains("INSUFFICIENT_EVIDENCE");
    }

    @Test
    @DisplayName("KAN-417: Out-of-scope term (48 months) routes ROUTE_OUT_OF_SCOPE and blocks formal release")
    void outOfScopeTerm_routesOutOfScope() {
        FullAffordabilityEvaluationRequest oosReq = completeRfpRequest("DOS-EXPL-OOS")
                .toBuilder()
                .proposedTermMonths(48)
                .build();

        VersionedCalculationSnapshot snapshot = orchestrator.evaluateAndVersion(oosReq);
        FormalCalculationGateResult gateResult = gate.evaluateGate(snapshot);

        assertThat(gateResult.isFormalReleaseAllowed()).isFalse();
        assertThat(gateResult.getDecision()).isEqualTo(GateDecision.ROUTE_OUT_OF_SCOPE);
    }

    @Test
    @DisplayName("KAN-416: Rejects unpinned snapshot missing inputHash or calculationRunId")
    void unpinnedSnapshot_throwsIllegalArgument() {
        VersionedCalculationSnapshot unpinned = VersionedCalculationSnapshot.builder()
                .dossierId("DOS-BAD")
                .analysisVersion(1)
                .build();

        assertThatThrownBy(() -> generator.generate(unpinned))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("inputHash");
    }

    @Test
    @DisplayName("KAN-418: Locked version manifest and scoped exception handler return exact HTTP 409/400 contracts")
    void versionManifestAndExceptionHandler_returnLockedVersionsAndCleanHttpErrors() {
        assertThat(BusinessLogicVersionManifest.asMap())
                .containsEntry("releaseVersion", "BL-RELEASE-1.0.0")
                .containsEntry("calculationEngineVersion", "CALC-ENGINE-V1")
                .containsEntry("explanationTemplateVersion", "M-AI-03-TEMPLATE-V1");

        FinancialBusinessExceptionHandler handler = new FinancialBusinessExceptionHandler();
        ResponseEntity<ApiResponse<Void>> conflictResp =
                handler.handleVersionConflict(new VersionConflictException("VERSION_CONFLICT: mismatch"));
        assertThat(conflictResp.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(conflictResp.getBody()).isNotNull();
        assertThat(conflictResp.getBody().getCode()).isEqualTo("VERSION_CONFLICT");

        ResponseEntity<ApiResponse<Void>> badReqResp =
                handler.handleIllegalArgument(new IllegalArgumentException("Invalid input"));
        assertThat(badReqResp.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(badReqResp.getBody()).isNotNull();
        assertThat(badReqResp.getBody().getCode()).isEqualTo("INVALID_FINANCIAL_INPUT");
    }
}
