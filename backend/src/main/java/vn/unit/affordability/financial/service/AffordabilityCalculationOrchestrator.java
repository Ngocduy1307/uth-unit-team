package vn.unit.affordability.financial.service;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import vn.unit.affordability.financial.dto.AffordabilityCalculationRequest;
import vn.unit.affordability.financial.dto.AffordabilityCalculationResult;
import vn.unit.affordability.financial.dto.DebtRegisterItemInput;
import vn.unit.affordability.financial.dto.ExpenseItemInput;
import vn.unit.affordability.financial.dto.FinancialInputValidationRequest;
import vn.unit.affordability.financial.dto.FrozenPolicySnapshot;
import vn.unit.affordability.financial.dto.FullAffordabilityEvaluationRequest;
import vn.unit.affordability.financial.dto.IncomeLedgerRequest;
import vn.unit.affordability.financial.dto.IncomeLedgerResult;
import vn.unit.affordability.financial.dto.MonthlyAffordabilityInput;
import vn.unit.affordability.financial.dto.PolicyParameters;
import vn.unit.affordability.financial.dto.RepaymentInstallmentInput;
import vn.unit.affordability.financial.dto.RepaymentScheduleInput;
import vn.unit.affordability.financial.dto.ValidationIssue;
import vn.unit.affordability.financial.dto.ValidationReport;
import vn.unit.affordability.financial.dto.VersionedCalculationSnapshot;
import vn.unit.affordability.financial.enums.DeduplicationStatus;
import vn.unit.affordability.financial.enums.PolicyOutcome;
import vn.unit.affordability.financial.enums.PreDisbursementStatus;
import vn.unit.affordability.financial.enums.SnapshotLifecycleState;
import vn.unit.affordability.financial.exception.VersionConflictException;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * End-to-end Calculation Orchestrator integrating:
 * - IncomeLedgerEngine (KAN-119, KAN-188)
 * - FinancialInputCompletenessValidator (KAN-198)
 * - AffordabilityCalculationEngine (KAN-210)
 * - InputFingerprintService (KAN-364)
 * - PolicyFreezeService & Reopen Recalculation Versioning (KAN-363, KAN-365)
 */
@Service
@RequiredArgsConstructor
public class AffordabilityCalculationOrchestrator {

    private final IncomeLedgerEngine incomeLedgerEngine;
    private final FinancialInputCompletenessValidator completenessValidator;
    private final AffordabilityCalculationEngine calculationEngine;
    private final InputFingerprintService fingerprintService;
    private final PolicyFreezeService policyFreezeService;

    private final Map<String, List<VersionedCalculationSnapshot>> versionStore = new ConcurrentHashMap<>();

    public synchronized VersionedCalculationSnapshot evaluateAndVersion(FullAffordabilityEvaluationRequest request) {
        if (request == null || request.getDossierId() == null || request.getDossierId().isBlank()) {
            throw new BusinessValidationException("dossierId is required for affordability evaluation");
        }
        return executeVersionedCalculation(request, false);
    }

    /**
     * Freezes policy_version and threshold parameters at Maker submit time (KAN-365).
     */
    public synchronized VersionedCalculationSnapshot freezePolicyOnMakerSubmit(String dossierId, String makerId) {
        List<VersionedCalculationSnapshot> history = versionStore.get(dossierId);
        if (history == null || history.isEmpty()) {
            throw new ResourceNotFoundException("No calculation snapshot found for dossier: " + dossierId);
        }

        int lastIdx = history.size() - 1;
        VersionedCalculationSnapshot latest = history.get(lastIdx);

        if (latest.getLifecycleState() == SnapshotLifecycleState.FROZEN) {
            return latest;
        }
        if (latest.getLifecycleState() != SnapshotLifecycleState.ACTIVE) {
            throw new BusinessValidationException(
                    "Only an ACTIVE snapshot can be frozen at Maker submit; current state: "
                            + latest.getLifecycleState());
        }

        PolicyOutcome outcome = latest.getCalculationResult().getPolicyOutcome();
        if (outcome == PolicyOutcome.INSUFFICIENT_EVIDENCE || outcome == PolicyOutcome.OUT_OF_SCOPE) {
            throw new BusinessValidationException(
                    "Cannot submit/freeze dossier with blocking outcome: " + outcome);
        }

        PolicyParameters policyToFreeze = extractPolicyFromStore(dossierId, latest.getAnalysisVersion());
        FrozenPolicySnapshot frozenPolicy = policyFreezeService.freezeAtMakerSubmit(
                dossierId, latest.getAnalysisVersion(), policyToFreeze, makerId);

        VersionedCalculationSnapshot frozenSnapshot = latest.toBuilder()
                .lifecycleState(SnapshotLifecycleState.FROZEN)
                .frozenPolicy(frozenPolicy)
                .replayedFromCache(false)
                .build();

        history.set(lastIdx, frozenSnapshot);
        return frozenSnapshot;
    }

    /**
     * Marks previous snapshot SUPERSEDED, increments analysisVersion + 1, and recalculates automatically
     * when a dossier is reopened by Checker or updated with new evidence/policy (KAN-363).
     */
    public synchronized VersionedCalculationSnapshot reopenAndRecalculate(
            String dossierId,
            FullAffordabilityEvaluationRequest updatedRequest,
            String actorId,
            String reason) {

        if (updatedRequest == null) {
            throw new BusinessValidationException("Updated evaluation request is required for reopen recalculation");
        }
        if (reason == null || reason.isBlank()) {
            throw new BusinessValidationException("Reopen reason is required for audit trail (KAN-89)");
        }

        FullAffordabilityEvaluationRequest normalized = updatedRequest.toBuilder()
                .dossierId(dossierId)
                .requestedAnalysisVersion(null)
                .actorId(actorId)
                .changeReason(reason.trim())
                .build();

        return executeVersionedCalculation(normalized, true);
    }

    public List<VersionedCalculationSnapshot> getVersionHistory(String dossierId) {
        List<VersionedCalculationSnapshot> history = versionStore.get(dossierId);
        if (history == null || history.isEmpty()) {
            return List.of();
        }
        return Collections.unmodifiableList(new ArrayList<>(history));
    }

    public VersionedCalculationSnapshot getLatestVersion(String dossierId) {
        List<VersionedCalculationSnapshot> history = versionStore.get(dossierId);
        if (history == null || history.isEmpty()) {
            throw new ResourceNotFoundException("No calculation snapshot found for dossier: " + dossierId);
        }
        return history.get(history.size() - 1);
    }

    private final Map<String, PolicyParameters> activePolicies = new ConcurrentHashMap<>();

    private PolicyParameters extractPolicyFromStore(String dossierId, int version) {
        PolicyParameters policy = activePolicies.get(dossierId + "::v" + version);
        if (policy == null) {
            throw new IllegalStateException("Policy parameters not found for " + dossierId + " v" + version);
        }
        return policy;
    }

    private VersionedCalculationSnapshot executeVersionedCalculation(
            FullAffordabilityEvaluationRequest request,
            boolean isReopen) {

        String dossierId = request.getDossierId().trim();
        Map<String, Object> canonicalPayload = buildCanonicalInputPayload(request);
        String inputHash = fingerprintService.computeInputHash(canonicalPayload);
        String codeVersion = AffordabilityCalculationEngine.CODE_VERSION;
        String calculationRunId = fingerprintService.computeCalculationRunId(inputHash, codeVersion);

        List<VersionedCalculationSnapshot> history = versionStore.computeIfAbsent(dossierId, k -> new ArrayList<>());

        // 1. Check explicit requestedAnalysisVersion for idempotent replay or VERSION_CONFLICT (KAN-89 p. 3)
        if (request.getRequestedAnalysisVersion() != null) {
            int reqVer = request.getRequestedAnalysisVersion();
            for (VersionedCalculationSnapshot existing : history) {
                if (existing.getAnalysisVersion() == reqVer) {
                    if (existing.getInputHash().equals(inputHash) && existing.getCodeVersion().equals(codeVersion)) {
                        return existing.toBuilder().replayedFromCache(true).build();
                    }
                    throw new VersionConflictException(
                            "VERSION_CONFLICT: dossier " + dossierId + " version " + reqVer
                                    + " already exists with a different inputHash");
                }
            }
        }

        // 2. Check latest snapshot for idempotent replay, frozen guard, or automatic version bump
        int nextVersion = 1;
        if (!history.isEmpty()) {
            int lastIdx = history.size() - 1;
            VersionedCalculationSnapshot latest = history.get(lastIdx);

            if (!isReopen
                    && latest.getInputHash().equals(inputHash)
                    && latest.getCodeVersion().equals(codeVersion)) {
                return latest.toBuilder().replayedFromCache(true).build();
            }

            if (!isReopen && latest.getLifecycleState() == SnapshotLifecycleState.FROZEN) {
                throw new VersionConflictException(
                        "VERSION_CONFLICT: dossier " + dossierId + " version " + latest.getAnalysisVersion()
                                + " is FROZEN. Use reopenAndRecalculate to create version "
                                + (latest.getAnalysisVersion() + 1));
            }

            // Supersede previous active/frozen snapshot and increment version by exactly +1
            history.set(lastIdx, latest.toBuilder()
                    .lifecycleState(SnapshotLifecycleState.SUPERSEDED)
                    .replayedFromCache(false)
                    .build());
            nextVersion = latest.getAnalysisVersion() + 1;
        }

        // 3. Run Income Ledger Engine (KAN-119, KAN-188)
        IncomeLedgerResult incomeLedger = incomeLedgerEngine.buildLedger(IncomeLedgerRequest.builder()
                .dossierId(dossierId)
                .analysisDate(request.getAnalysisDate())
                .credits(request.getIncomeCredits())
                .payrollSlips(request.getPayrollSlips())
                .build());

        // 4. Run Input Completeness Validator (KAN-198)
        BigDecimal floorExpense = request.getPolicy() != null ? request.getPolicy().getFloorLivingExpense() : null;
        ValidationReport validationReport = completenessValidator.validate(FinancialInputValidationRequest.builder()
                .dossierId(dossierId)
                .analysisDate(request.getAnalysisDate())
                .forecastMonths(request.getForecastMonths())
                .approvedLivingExpenseFloor(floorExpense)
                .maxLiabilityEvidenceAgeDays(request.getMaxLiabilityEvidenceAgeDays())
                .salaryReceiptDayOfMonth(request.getSalaryReceiptDayOfMonth())
                .expenses(request.getExpenses())
                .debtRegister(request.getDebtRegister())
                .payrollDeductions(request.getPayrollDeductions())
                .repaymentSchedule(request.getRepaymentSchedule())
                .build());

        // 5. Assemble monthly vectors for AffordabilityCalculationEngine (KAN-210)
        List<MonthlyAffordabilityInput> monthlyVectors = assembleMonthlyVectors(
                request, incomeLedger, validationReport);

        AffordabilityCalculationResult calcResult = calculationEngine.calculate(
                AffordabilityCalculationRequest.builder()
                        .dossierId(dossierId)
                        .analysisDate(request.getAnalysisDate())
                        .currency(request.getCurrency())
                        .proposedTermMonths(request.getProposedTermMonths())
                        .policy(request.getPolicy())
                        .monthlyInputs(monthlyVectors)
                        .build());

        if (request.getPolicy() != null) {
            activePolicies.put(dossierId + "::v" + nextVersion, request.getPolicy());
        }

        String inputSnapshotId = "SNAP-" + dossierId + "-v" + nextVersion + "-"
                + UUID.randomUUID().toString().substring(0, 8);

        VersionedCalculationSnapshot snapshot = VersionedCalculationSnapshot.builder()
                .dossierId(dossierId)
                .analysisVersion(nextVersion)
                .inputSnapshotId(inputSnapshotId)
                .inputHash(inputHash)
                .calculationRunId(calculationRunId)
                .codeVersion(codeVersion)
                .policyVersion(request.getPolicy() != null ? request.getPolicy().getPolicyVersion() : null)
                .lifecycleState(SnapshotLifecycleState.ACTIVE)
                .frozenPolicy(null)
                .incomeLedgerResult(incomeLedger)
                .validationReport(validationReport)
                .calculationResult(calcResult)
                .actorId(request.getActorId())
                .createdAt(OffsetDateTime.now())
                .changeReason(request.getChangeReason())
                .replayedFromCache(false)
                .build();

        history.add(snapshot);
        return snapshot;
    }

    private List<MonthlyAffordabilityInput> assembleMonthlyVectors(
            FullAffordabilityEvaluationRequest request,
            IncomeLedgerResult incomeLedger,
            ValidationReport validationReport) {

        List<YearMonth> forecastMonths = request.getForecastMonths();
        if (forecastMonths == null || forecastMonths.isEmpty()) {
            return List.of();
        }

        List<String> globalBlockingReasons = new ArrayList<>();
        if (!incomeLedger.isLedgerReady()) {
            globalBlockingReasons.addAll(incomeLedger.getBlockingReasons());
        }
        if (!validationReport.isCanProceedToFormalCalculation()) {
            for (ValidationIssue err : validationReport.getErrors()) {
                globalBlockingReasons.add(err.getCode() + ": " + err.getMessage());
            }
        }
        boolean hasGlobalUnknown = !globalBlockingReasons.isEmpty();

        YearMonth disbursementMonth = (request.getRepaymentSchedule() != null
                && request.getRepaymentSchedule().getDisbursementDate() != null)
                ? YearMonth.from(request.getRepaymentSchedule().getDisbursementDate())
                : forecastMonths.get(0);

        List<MonthlyAffordabilityInput> vectors = new ArrayList<>(forecastMonths.size());
        for (YearMonth month : forecastMonths) {
            BigDecimal income = incomeLedger.isLedgerReady() ? incomeLedger.getProjectedLowestSixIncome() : null;
            BigDecimal reviewedExpense = sumReviewedExpensesForMonth(request.getExpenses(), month);
            BigDecimal existingDebt = sumExistingDebtsForMonth(request.getDebtRegister(), month, disbursementMonth);
            BigDecimal proposedPayment = sumProposedPaymentsForMonth(request.getRepaymentSchedule(), month);

            vectors.add(MonthlyAffordabilityInput.builder()
                    .month(month)
                    .eligibleNetIncome(income)
                    .reviewedLivingExpense(reviewedExpense)
                    .existingDebtService(existingDebt)
                    .proposedLoanPayment(proposedPayment)
                    .hasUnknownMaterialInput(hasGlobalUnknown)
                    .unknownInputReasons(hasGlobalUnknown ? Collections.unmodifiableList(globalBlockingReasons) : List.of())
                    .build());
        }
        return vectors;
    }

    private BigDecimal sumReviewedExpensesForMonth(List<ExpenseItemInput> expenses, YearMonth month) {
        if (expenses == null || expenses.isEmpty()) {
            return null;
        }
        boolean found = false;
        BigDecimal total = BigDecimal.ZERO;
        for (ExpenseItemInput item : expenses) {
            if (item == null || item.isExcludedFromExpense() || !month.equals(item.getPeriod())) {
                continue;
            }
            if (item.getDeclaredAmount() == null || item.getApplicantShareRatio() == null) {
                return null;
            }
            found = true;
            total = total.add(item.getDeclaredAmount().multiply(item.getApplicantShareRatio()));
        }
        return found ? total : null;
    }

    private BigDecimal sumExistingDebtsForMonth(
            List<DebtRegisterItemInput> obligations,
            YearMonth month,
            YearMonth disbursementMonth) {

        if (obligations == null || obligations.isEmpty()) {
            return BigDecimal.ZERO;
        }
        BigDecimal total = BigDecimal.ZERO;
        for (DebtRegisterItemInput debt : obligations) {
            if (debt == null || debt.getDeduplicationStatus() == DeduplicationStatus.DUPLICATE_EXCLUDED) {
                continue;
            }
            if (debt.getMonthlyPayment() == null) {
                return null;
            }
            if (debt.isPreDisbursementObligation()) {
                if (debt.getPreDisbursementStatus() == PreDisbursementStatus.CARRY_IN
                        && month.equals(disbursementMonth)) {
                    total = total.add(debt.getMonthlyPayment());
                }
                continue;
            }
            if (debt.getMaturityDate() != null && month.isAfter(YearMonth.from(debt.getMaturityDate()))) {
                continue;
            }
            total = total.add(debt.getMonthlyPayment());
        }
        return total;
    }

    private BigDecimal sumProposedPaymentsForMonth(RepaymentScheduleInput schedule, YearMonth month) {
        if (schedule == null || schedule.getInstallments() == null) {
            return null;
        }
        BigDecimal total = BigDecimal.ZERO;
        for (RepaymentInstallmentInput row : schedule.getInstallments()) {
            if (row == null || row.getDueDate() == null) {
                continue;
            }
            if (YearMonth.from(row.getDueDate()).equals(month)) {
                if (row.getPrincipal() == null || row.getInterest() == null || row.getMandatoryFee() == null) {
                    return null;
                }
                total = total.add(row.getPrincipal())
                        .add(row.getInterest())
                        .add(row.getMandatoryFee());
            }
        }
        return total;
    }

    private Map<String, Object> buildCanonicalInputPayload(FullAffordabilityEvaluationRequest req) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("analysisDate", req.getAnalysisDate());
        map.put("currency", req.getCurrency());
        map.put("debtRegister", req.getDebtRegister());
        map.put("dossierId", req.getDossierId());
        map.put("expenses", req.getExpenses());
        map.put("forecastMonths", req.getForecastMonths());
        map.put("incomeCredits", req.getIncomeCredits());
        map.put("maxLiabilityEvidenceAgeDays", req.getMaxLiabilityEvidenceAgeDays());
        map.put("payrollDeductions", req.getPayrollDeductions());
        map.put("payrollSlips", req.getPayrollSlips());
        map.put("policy", req.getPolicy());
        map.put("proposedTermMonths", req.getProposedTermMonths());
        map.put("repaymentSchedule", req.getRepaymentSchedule());
        map.put("salaryReceiptDayOfMonth", req.getSalaryReceiptDayOfMonth());
        return map;
    }
}
