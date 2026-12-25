package vn.unit.affordability.financial.service;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.CalculateDossierRequest;
import vn.unit.affordability.financial.dto.CalculationResultResponse;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.financial.dto.ScenarioDetailResponse;
import vn.unit.affordability.financial.model.CalculationResult;
import vn.unit.affordability.financial.model.DebtRecord;
import vn.unit.affordability.financial.model.Expense;
import vn.unit.affordability.financial.model.Obligation;
import vn.unit.affordability.financial.model.PolicyVersion;
import vn.unit.affordability.financial.model.ScenarioDetail;
import vn.unit.affordability.financial.repository.CalculationResultRepository;
import vn.unit.affordability.financial.repository.DebtRecordRepository;
import vn.unit.affordability.financial.repository.ExpenseRepository;
import vn.unit.affordability.financial.repository.ObligationRepository;
import vn.unit.affordability.financial.repository.PolicyVersionRepository;
import vn.unit.affordability.financial.repository.ScenarioDetailRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class CalculationService {

    private static final BigDecimal DEFAULT_FLOOR_EXPENSE = new BigDecimal("5000000.00");

    private final DossierRepository dossierRepository;
    private final PolicyVersionRepository policyVersionRepository;
    private final CalculationResultRepository calculationResultRepository;
    private final ScenarioDetailRepository scenarioDetailRepository;
    private final IncomeAggregationService incomeAggregationService;
    private final ExpenseRepository expenseRepository;
    private final DebtRecordRepository debtRecordRepository;
    private final ObligationRepository obligationRepository;
    private final AuditLogRepository auditLogRepository;

    @Transactional
    public CalculationResultResponse calculateAndSave(
            String dossierId,
            CalculateDossierRequest request,
            String actorId) {
        Dossier dossier = requireDossier(dossierId);
        PolicyVersion policy = policyVersionRepository.findFirstByIsActiveTrueOrderByCreatedAtDesc()
                .orElseThrow(() -> new BusinessValidationException("No active policy version configured"));

        CalculateDossierRequest effectiveReq = request != null ? request : new CalculateDossierRequest();

        BigDecimal eligibleNetIncome = resolveEligibleIncome(dossierId, effectiveReq);
        BigDecimal declaredLivingExpenses = resolveDeclaredExpenses(dossier, effectiveReq);
        BigDecimal floorLivingExpenses = effectiveReq.getFloorLivingExpenses() != null
                ? scaleMoney(effectiveReq.getFloorLivingExpenses())
                : DEFAULT_FLOOR_EXPENSE;
        BigDecimal effectiveLivingExpenses = declaredLivingExpenses.max(floorLivingExpenses);
        BigDecimal existingDebtService = resolveExistingDebtService(dossierId, effectiveReq);

        BigDecimal proposedLoanAmount = effectiveReq.getProposedLoanAmount() != null
                ? scaleMoney(effectiveReq.getProposedLoanAmount())
                : requirePositiveValue(dossier.getRequestedAmount(), "proposedLoanAmount");
        Integer proposedLoanTenorMonths = effectiveReq.getProposedLoanTenorMonths() != null
                ? effectiveReq.getProposedLoanTenorMonths()
                : requirePositiveTenor(dossier.getRequestedTenorMonths());
        BigDecimal proposedInterestRate = effectiveReq.getProposedInterestRate() != null
                ? effectiveReq.getProposedInterestRate().setScale(2, RoundingMode.HALF_UP)
                : requirePositiveValue(dossier.getProposedInterestRate(), "proposedInterestRate");

        BigDecimal proposedLoanPayment = calculateMonthlyPayment(
                proposedLoanAmount, proposedInterestRate, proposedLoanTenorMonths);

        List<CalculationResult> previousResults =
                calculationResultRepository.findByDossierIdOrderByAnalysisVersionDesc(dossierId);
        int nextVersion = previousResults.isEmpty() ? 1 : previousResults.get(0).getAnalysisVersion() + 1;

        List<CalculationResult> superseded = new ArrayList<>();
        for (CalculationResult prev : previousResults) {
            if ("VALID".equalsIgnoreCase(prev.getStatus()) || "FROZEN".equalsIgnoreCase(prev.getStatus())) {
                prev.setStatus("STALE");
                superseded.add(prev);
            }
        }
        if (!superseded.isEmpty()) {
            calculationResultRepository.saveAll(superseded);
        }

        String calcId = UUID.randomUUID().toString();
        ScenarioDetail baseScenario = buildScenario(
                calcId, "BASE", eligibleNetIncome, effectiveLivingExpenses,
                existingDebtService, proposedLoanPayment, policy);
        ScenarioDetail stress1Scenario = buildScenario(
                calcId, "STRESS_1",
                scaleMoney(eligibleNetIncome.multiply(policy.getStress1IncomeFactor())),
                effectiveLivingExpenses,
                existingDebtService, proposedLoanPayment, policy);
        ScenarioDetail stress2Scenario = buildScenario(
                calcId, "STRESS_2",
                scaleMoney(eligibleNetIncome.multiply(policy.getStress2IncomeFactor())),
                scaleMoney(effectiveLivingExpenses.multiply(policy.getStress2ExpenseFactor())),
                existingDebtService, proposedLoanPayment, policy);

        String policyOutcome = resolveOverallOutcome(baseScenario, stress1Scenario, stress2Scenario);

        CalculationResult resultEntity = CalculationResult.builder()
                .id(calcId)
                .dossierId(dossierId)
                .analysisVersion(nextVersion)
                .policyVersionId(policy.getId())
                .dossierVersion(dossier.getVersion() != null ? dossier.getVersion() : 0L)
                .status("VALID")
                .policyOutcome(policyOutcome)
                .eligibleNetIncome(eligibleNetIncome)
                .declaredLivingExpenses(declaredLivingExpenses)
                .floorLivingExpenses(floorLivingExpenses)
                .effectiveLivingExpenses(effectiveLivingExpenses)
                .existingDebtService(existingDebtService)
                .proposedLoanAmount(proposedLoanAmount)
                .proposedLoanTenorMonths(proposedLoanTenorMonths)
                .proposedInterestRate(proposedInterestRate)
                .proposedLoanPayment(proposedLoanPayment)
                .createdBy(actorId)
                .build();

        CalculationResult savedResult = calculationResultRepository.save(resultEntity);
        List<ScenarioDetail> savedScenarios = scenarioDetailRepository.saveAll(
                List.of(baseScenario, stress1Scenario, stress2Scenario));

        String reason = effectiveReq.getReason() != null && !effectiveReq.getReason().isBlank()
                ? effectiveReq.getReason().trim()
                : "Calculated 3-scenario affordability snapshot";
        recordAudit(
                dossierId,
                savedResult.getId(),
                "CREATE",
                null,
                "v" + nextVersion + ":" + policyOutcome,
                actorId,
                reason
        );

        return toResponse(savedResult, policy.getVersionCode(), dossier, savedScenarios);
    }

    public List<CalculationResultResponse> getCalculationHistory(String dossierId) {
        Dossier dossier = requireDossier(dossierId);
        List<CalculationResult> results =
                calculationResultRepository.findByDossierIdOrderByAnalysisVersionDesc(dossierId);
        if (results.isEmpty()) {
            return List.of();
        }
        Map<String, PolicyVersion> policyMap = loadPolicyMap(results);
        List<String> calcIds = results.stream().map(CalculationResult::getId).toList();
        Map<String, List<ScenarioDetail>> scenariosByCalcId =
                scenarioDetailRepository.findByCalculationResultIdInOrderByScenarioTypeAsc(calcIds).stream()
                        .collect(Collectors.groupingBy(ScenarioDetail::getCalculationResultId));
        return results.stream()
                .map(calc -> {
                    List<ScenarioDetail> scenarios = scenariosByCalcId.getOrDefault(calc.getId(), List.of());
                    PolicyVersion policy = policyMap.get(calc.getPolicyVersionId());
                    return toResponse(calc, policy != null ? policy.getVersionCode() : null, dossier, scenarios);
                })
                .toList();
    }

    public CalculationResultResponse getCalculationByVersion(String dossierId, Integer analysisVersion) {
        Dossier dossier = requireDossier(dossierId);
        CalculationResult calc = calculationResultRepository
                .findByDossierIdAndAnalysisVersion(dossierId, analysisVersion)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Calculation result not found for dossier " + dossierId + " version " + analysisVersion));
        PolicyVersion policy = policyVersionRepository.findById(calc.getPolicyVersionId()).orElse(null);
        List<ScenarioDetail> scenarios =
                scenarioDetailRepository.findByCalculationResultIdOrderByScenarioTypeAsc(calc.getId());
        return toResponse(calc, policy != null ? policy.getVersionCode() : null, dossier, scenarios);
    }

    public CalculationResultResponse getLatestCalculation(String dossierId) {
        Dossier dossier = requireDossier(dossierId);
        CalculationResult calc = calculationResultRepository
                .findFirstByDossierIdOrderByAnalysisVersionDesc(dossierId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "No calculation result found for dossier: " + dossierId));
        PolicyVersion policy = policyVersionRepository.findById(calc.getPolicyVersionId()).orElse(null);
        List<ScenarioDetail> scenarios =
                scenarioDetailRepository.findByCalculationResultIdOrderByScenarioTypeAsc(calc.getId());
        return toResponse(calc, policy != null ? policy.getVersionCode() : null, dossier, scenarios);
    }

    private ScenarioDetail buildScenario(
            String calcId,
            String scenarioType,
            BigDecimal adjustedIncome,
            BigDecimal effectiveExpense,
            BigDecimal existingDebtService,
            BigDecimal proposedLoanPayment,
            PolicyVersion policy) {
        BigDecimal totalDebtService = scaleMoney(existingDebtService.add(proposedLoanPayment));
        BigDecimal residualRt = scaleMoney(adjustedIncome.subtract(effectiveExpense).subtract(totalDebtService));
        BigDecimal dtiQt = adjustedIncome.compareTo(BigDecimal.ZERO) > 0
                ? totalDebtService.divide(adjustedIncome, 4, RoundingMode.HALF_UP)
                : BigDecimal.ZERO.setScale(4, RoundingMode.HALF_UP);
        boolean pass = dtiQt.compareTo(policy.getMaxDtiLimit()) <= 0
                && residualRt.compareTo(policy.getMinResidualLimit()) >= 0;

        return ScenarioDetail.builder()
                .id(UUID.randomUUID().toString())
                .calculationResultId(calcId)
                .scenarioType(scenarioType)
                .adjustedIncome(scaleMoney(adjustedIncome))
                .effectiveExpense(scaleMoney(effectiveExpense))
                .existingDebtService(scaleMoney(existingDebtService))
                .proposedLoanPayment(scaleMoney(proposedLoanPayment))
                .totalDebtService(totalDebtService)
                .residualRt(residualRt)
                .dtiQt(dtiQt)
                .policyStatus(pass ? "PASS" : "FAIL")
                .build();
    }

    private String resolveOverallOutcome(ScenarioDetail base, ScenarioDetail s1, ScenarioDetail s2) {
        if ("PASS".equals(base.getPolicyStatus())
                && "PASS".equals(s1.getPolicyStatus())
                && "PASS".equals(s2.getPolicyStatus())) {
            return "PASS";
        }
        if ("PASS".equals(base.getPolicyStatus())) {
            return "CONDITIONAL";
        }
        return "FAIL";
    }

    private BigDecimal resolveEligibleIncome(String dossierId, CalculateDossierRequest req) {
        if (req.getEligibleNetIncome() != null) {
            return scaleMoney(req.getEligibleNetIncome());
        }
        IncomeSummaryResponse summary = incomeAggregationService.getIncomeSummary(dossierId);
        if (summary != null && summary.getEligibleMonthlyIncome() != null) {
            return scaleMoney(summary.getEligibleMonthlyIncome());
        }
        return BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal resolveDeclaredExpenses(Dossier dossier, CalculateDossierRequest req) {
        if (req.getDeclaredLivingExpenses() != null) {
            return scaleMoney(req.getDeclaredLivingExpenses());
        }
        BigDecimal expenseSum = expenseRepository.findByDossierIdOrderByCreatedAtAsc(dossier.getId()).stream()
                .map(Expense::getMonthlyEquivalent)
                .filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        if (expenseSum.compareTo(BigDecimal.ZERO) > 0) {
            return scaleMoney(expenseSum);
        }
        return dossier.getMonthlyDeclaredLivingExpense() != null
                ? scaleMoney(dossier.getMonthlyDeclaredLivingExpense())
                : BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
    }

    private BigDecimal resolveExistingDebtService(String dossierId, CalculateDossierRequest req) {
        if (req.getExistingDebtService() != null) {
            return scaleMoney(req.getExistingDebtService());
        }
        BigDecimal debtRecordsSum = debtRecordRepository.findByDossierIdOrderByCreatedAtAsc(dossierId).stream()
                .filter(d -> !"PAID_OFF".equalsIgnoreCase(d.getStatus()))
                .map(DebtRecord::getMonthlyPayment)
                .filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal obligationsSum = obligationRepository.findByDossierIdAndIsIncludedInDtiTrue(dossierId).stream()
                .map(Obligation::getMonthlyPayment)
                .filter(Objects::nonNull)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        return scaleMoney(debtRecordsSum.add(obligationsSum));
    }

    private BigDecimal calculateMonthlyPayment(BigDecimal principal, BigDecimal annualRatePercent, int tenorMonths) {
        BigDecimal monthlyRate = annualRatePercent
                .divide(BigDecimal.valueOf(100), 10, RoundingMode.HALF_UP)
                .divide(BigDecimal.valueOf(12), 10, RoundingMode.HALF_UP);
        if (monthlyRate.compareTo(BigDecimal.ZERO) == 0) {
            return principal.divide(BigDecimal.valueOf(tenorMonths), 2, RoundingMode.HALF_UP);
        }
        BigDecimal onePlusR = BigDecimal.ONE.add(monthlyRate);
        BigDecimal onePlusRPowN = onePlusR.pow(tenorMonths, new MathContext(15, RoundingMode.HALF_UP));
        BigDecimal numerator = principal.multiply(monthlyRate).multiply(onePlusRPowN);
        BigDecimal denominator = onePlusRPowN.subtract(BigDecimal.ONE);
        return numerator.divide(denominator, 2, RoundingMode.HALF_UP);
    }

    private BigDecimal requirePositiveValue(BigDecimal value, String field) {
        if (value == null || value.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessValidationException(field + " is required and must be positive");
        }
        return scaleMoney(value);
    }

    private Integer requirePositiveTenor(Integer tenor) {
        if (tenor == null || tenor < 1) {
            throw new BusinessValidationException("proposedLoanTenorMonths is required and must be >= 1");
        }
        return tenor;
    }

    private BigDecimal scaleMoney(BigDecimal value) {
        return value.setScale(2, RoundingMode.HALF_UP);
    }

    private Dossier requireDossier(String dossierId) {
        return dossierRepository.findById(dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + dossierId));
    }

    private Map<String, PolicyVersion> loadPolicyMap(List<CalculationResult> results) {
        List<String> policyIds = results.stream()
                .map(CalculationResult::getPolicyVersionId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        if (policyIds.isEmpty()) {
            return Map.of();
        }
        return policyVersionRepository.findAllById(policyIds).stream()
                .collect(Collectors.toMap(PolicyVersion::getId, Function.identity()));
    }

    private void recordAudit(
            String dossierId,
            String entityId,
            String action,
            String oldValue,
            String newValue,
            String actorId,
            String reason) {
        AuditLog log = AuditLog.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .entityName("CALCULATION_RESULT")
                .entityId(entityId)
                .action(action)
                .fieldName("calculation_results")
                .oldValue(oldValue)
                .newValue(newValue)
                .actorId(actorId)
                .actorRole("MAKER")
                .reason(reason)
                .build();
        auditLogRepository.save(log);
    }

    private CalculationResultResponse toResponse(
            CalculationResult calc,
            String policyVersionCode,
            Dossier dossier,
            List<ScenarioDetail> scenarios) {
        Long currentDossierVersion = dossier.getVersion() != null ? dossier.getVersion() : 0L;
        boolean stale = "STALE".equalsIgnoreCase(calc.getStatus())
                || !Objects.equals(calc.getDossierVersion(), currentDossierVersion);

        return CalculationResultResponse.builder()
                .id(calc.getId())
                .dossierId(calc.getDossierId())
                .analysisVersion(calc.getAnalysisVersion())
                .policyVersionId(calc.getPolicyVersionId())
                .policyVersionCode(policyVersionCode)
                .dossierVersion(calc.getDossierVersion())
                .status(stale && "VALID".equalsIgnoreCase(calc.getStatus()) ? "STALE" : calc.getStatus())
                .stale(stale)
                .policyOutcome(calc.getPolicyOutcome())
                .eligibleNetIncome(calc.getEligibleNetIncome())
                .declaredLivingExpenses(calc.getDeclaredLivingExpenses())
                .floorLivingExpenses(calc.getFloorLivingExpenses())
                .effectiveLivingExpenses(calc.getEffectiveLivingExpenses())
                .existingDebtService(calc.getExistingDebtService())
                .proposedLoanAmount(calc.getProposedLoanAmount())
                .proposedLoanTenorMonths(calc.getProposedLoanTenorMonths())
                .proposedInterestRate(calc.getProposedInterestRate())
                .proposedLoanPayment(calc.getProposedLoanPayment())
                .failureReason(calc.getFailureReason())
                .createdBy(calc.getCreatedBy())
                .createdAt(calc.getCreatedAt())
                .scenarios(scenarios.stream().map(this::toScenarioResponse).toList())
                .build();
    }

    private ScenarioDetailResponse toScenarioResponse(ScenarioDetail s) {
        return ScenarioDetailResponse.builder()
                .id(s.getId())
                .scenarioType(s.getScenarioType())
                .adjustedIncome(s.getAdjustedIncome())
                .effectiveExpense(s.getEffectiveExpense())
                .existingDebtService(s.getExistingDebtService())
                .proposedLoanPayment(s.getProposedLoanPayment())
                .totalDebtService(s.getTotalDebtService())
                .residualRt(s.getResidualRt())
                .dtiQt(s.getDtiQt())
                .policyStatus(s.getPolicyStatus())
                .build();
    }
}
