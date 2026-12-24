package vn.unit.affordability.financial.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.CalculateDossierRequest;
import vn.unit.affordability.financial.dto.CalculationResultResponse;
import vn.unit.affordability.financial.model.CalculationResult;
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
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CalculationServiceTest {

    @Mock
    private DossierRepository dossierRepository;

    @Mock
    private PolicyVersionRepository policyVersionRepository;

    @Mock
    private CalculationResultRepository calculationResultRepository;

    @Mock
    private ScenarioDetailRepository scenarioDetailRepository;

    @Mock
    private IncomeAggregationService incomeAggregationService;

    @Mock
    private ExpenseRepository expenseRepository;

    @Mock
    private DebtRecordRepository debtRecordRepository;

    @Mock
    private ObligationRepository obligationRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    private CalculationService calculationService;

    @BeforeEach
    void setUp() {
        calculationService = new CalculationService(
                dossierRepository,
                policyVersionRepository,
                calculationResultRepository,
                scenarioDetailRepository,
                incomeAggregationService,
                expenseRepository,
                debtRecordRepository,
                obligationRepository,
                auditLogRepository
        );
    }

    @Test
    @DisplayName("Saves 3-scenario calculation snapshot with BigDecimal precision, increments analysisVersion, and marks old VALID as STALE")
    void shouldCalculateThreeScenariosAndVersion() {
        Dossier dossier = Dossier.builder().id("dos-1").version(2L).build();
        PolicyVersion policy = PolicyVersion.builder()
                .id("pol-1")
                .versionCode("POL-2026-V1")
                .maxDtiLimit(new BigDecimal("0.5000"))
                .minResidualLimit(new BigDecimal("5000000.00"))
                .stress1IncomeFactor(new BigDecimal("0.8000"))
                .stress2IncomeFactor(new BigDecimal("0.8000"))
                .stress2ExpenseFactor(new BigDecimal("1.1000"))
                .isActive(true)
                .build();
        CalculationResult prevValid = CalculationResult.builder()
                .id("calc-v1")
                .dossierId("dos-1")
                .analysisVersion(1)
                .dossierVersion(1L)
                .status("VALID")
                .build();

        when(dossierRepository.findById("dos-1")).thenReturn(Optional.of(dossier));
        when(policyVersionRepository.findFirstByIsActiveTrueOrderByCreatedAtDesc()).thenReturn(Optional.of(policy));
        when(calculationResultRepository.findByDossierIdOrderByAnalysisVersionDesc("dos-1"))
                .thenReturn(List.of(prevValid));
        when(calculationResultRepository.save(any(CalculationResult.class))).thenAnswer(inv -> inv.getArgument(0));
        when(scenarioDetailRepository.saveAll(anyList())).thenAnswer(inv -> inv.getArgument(0));
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        CalculateDossierRequest req = CalculateDossierRequest.builder()
                .eligibleNetIncome(new BigDecimal("30000000.00"))
                .declaredLivingExpenses(new BigDecimal("8000000.00"))
                .floorLivingExpenses(new BigDecimal("5000000.00"))
                .existingDebtService(new BigDecimal("2000000.00"))
                .proposedLoanAmount(new BigDecimal("120000000.00"))
                .proposedLoanTenorMonths(24)
                .proposedInterestRate(new BigDecimal("12.00"))
                .reason("Calculate affordability v2")
                .build();

        CalculationResultResponse res = calculationService.calculateAndSave("dos-1", req, "maker01");

        assertEquals(2, res.getAnalysisVersion());
        assertEquals(2L, res.getDossierVersion());
        assertEquals("POL-2026-V1", res.getPolicyVersionCode());
        assertEquals("VALID", res.getStatus());
        assertFalse(res.isStale());
        assertEquals(3, res.getScenarios().size());
        assertEquals("STALE", prevValid.getStatus());
        verify(auditLogRepository).save(any(AuditLog.class));
    }

    @Test
    @DisplayName("Retrieves calculation by analysisVersion and flags STALE when dossierVersion advanced")
    void shouldRetrieveByVersionAndDetectStale() {
        Dossier dossier = Dossier.builder().id("dos-1").version(4L).build();
        CalculationResult calc = CalculationResult.builder()
                .id("calc-1")
                .dossierId("dos-1")
                .analysisVersion(1)
                .policyVersionId("pol-1")
                .dossierVersion(3L)
                .status("VALID")
                .policyOutcome("PASS")
                .eligibleNetIncome(new BigDecimal("30000000.00"))
                .declaredLivingExpenses(new BigDecimal("8000000.00"))
                .floorLivingExpenses(new BigDecimal("5000000.00"))
                .effectiveLivingExpenses(new BigDecimal("8000000.00"))
                .existingDebtService(new BigDecimal("2000000.00"))
                .proposedLoanAmount(new BigDecimal("100000000.00"))
                .proposedLoanTenorMonths(24)
                .proposedInterestRate(new BigDecimal("10.00"))
                .proposedLoanPayment(new BigDecimal("4614492.63"))
                .createdBy("maker01")
                .build();
        ScenarioDetail base = ScenarioDetail.builder()
                .id("sc-1")
                .calculationResultId("calc-1")
                .scenarioType("BASE")
                .adjustedIncome(new BigDecimal("30000000.00"))
                .effectiveExpense(new BigDecimal("8000000.00"))
                .existingDebtService(new BigDecimal("2000000.00"))
                .proposedLoanPayment(new BigDecimal("4614492.63"))
                .totalDebtService(new BigDecimal("6614492.63"))
                .residualRt(new BigDecimal("15385507.37"))
                .dtiQt(new BigDecimal("0.2205"))
                .policyStatus("PASS")
                .build();

        when(dossierRepository.findById("dos-1")).thenReturn(Optional.of(dossier));
        when(calculationResultRepository.findByDossierIdAndAnalysisVersion("dos-1", 1))
                .thenReturn(Optional.of(calc));
        when(policyVersionRepository.findById("pol-1"))
                .thenReturn(Optional.of(PolicyVersion.builder().id("pol-1").versionCode("POL-2026-V1").build()));
        when(scenarioDetailRepository.findByCalculationResultIdOrderByScenarioTypeAsc("calc-1"))
                .thenReturn(List.of(base));

        CalculationResultResponse res = calculationService.getCalculationByVersion("dos-1", 1);

        assertEquals(1, res.getAnalysisVersion());
        assertTrue(res.isStale());
        assertEquals("STALE", res.getStatus());
        assertEquals(1, res.getScenarios().size());
        assertEquals(new BigDecimal("15385507.37"), res.getScenarios().get(0).getResidualRt());

        when(calculationResultRepository.findByDossierIdAndAnalysisVersion("dos-1", 99))
                .thenReturn(Optional.empty());
        assertThrows(ResourceNotFoundException.class,
                () -> calculationService.getCalculationByVersion("dos-1", 99));
    }
}
