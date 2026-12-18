package vn.unit.affordability.financial.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.AffordabilitySnapshotResponse;
import vn.unit.affordability.financial.dto.EvaluateAffordabilityRequest;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.financial.dto.MonthlyIncomeBreakdownDto;
import vn.unit.affordability.financial.model.AffordabilitySnapshot;
import vn.unit.affordability.financial.model.Expense;
import vn.unit.affordability.financial.model.RepaymentSchedule;
import vn.unit.affordability.financial.repository.AffordabilitySnapshotRepository;
import vn.unit.affordability.financial.repository.ExpenseRepository;
import vn.unit.affordability.financial.repository.ObligationRepository;
import vn.unit.affordability.financial.repository.RepaymentScheduleRepository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class FinancialServiceTest {

    @Mock
    private ObligationRepository obligationRepository;

    @Mock
    private AffordabilitySnapshotRepository snapshotRepository;

    @Mock
    private DossierRepository dossierRepository;

    @Mock
    private IncomeAggregationService incomeAggregationService;

    @Mock
    private ExpenseRepository expenseRepository;

    @Mock
    private RepaymentScheduleRepository repaymentScheduleRepository;

    private FinancialService financialService;

    @BeforeEach
    void setUp() {
        financialService = new FinancialService(
                obligationRepository,
                snapshotRepository,
                dossierRepository,
                incomeAggregationService,
                expenseRepository,
                repaymentScheduleRepository
        );
    }

    @Test
    @DisplayName("Evaluates affordability, attaches dossierVersion, monthlyBreakdown, worstMonth, and schedules")
    void shouldEvaluateWithMonthlyBreakdownAndWorstMonth() {
        Dossier dossier = Dossier.builder().id("dos-1").version(3L).build();
        when(dossierRepository.findById("dos-1")).thenReturn(Optional.of(dossier));
        when(obligationRepository.findByDossierIdAndIsIncludedInDtiTrue("dos-1")).thenReturn(List.of());
        when(snapshotRepository.findByDossierIdOrderBySnapshotVersionDesc("dos-1")).thenReturn(List.of());
        when(snapshotRepository.save(any(AffordabilitySnapshot.class))).thenAnswer(inv -> inv.getArgument(0));
        when(expenseRepository.findByDossierIdOrderByCreatedAtAsc("dos-1")).thenReturn(List.of(
                Expense.builder().id("exp-1").dossierId("dos-1").monthlyEquivalent(new BigDecimal("8000000.00")).build()
        ));
        when(repaymentScheduleRepository.findByDossierIdOrderByDueDateAscInstallmentNumberAsc("dos-1"))
                .thenReturn(List.of(
                        RepaymentSchedule.builder()
                                .id("rs-1")
                                .debtRecordId("debt-1")
                                .dossierId("dos-1")
                                .installmentNumber(1)
                                .dueDate(LocalDate.of(2026, 11, 15))
                                .principalDue(new BigDecimal("2000000.00"))
                                .interestDue(new BigDecimal("500000.00"))
                                .totalDue(new BigDecimal("2500000.00"))
                                .status("UPCOMING")
                                .build()
                ));
        when(incomeAggregationService.getIncomeSummary("dos-1")).thenReturn(IncomeSummaryResponse.builder()
                .dossierId("dos-1")
                .monthlyBreakdown(List.of(
                        MonthlyIncomeBreakdownDto.builder()
                                .month("2026-10")
                                .eligibleAmount(new BigDecimal("30000000.00"))
                                .build(),
                        MonthlyIncomeBreakdownDto.builder()
                                .month("2026-11")
                                .eligibleAmount(new BigDecimal("22000000.00"))
                                .build()
                ))
                .build());

        EvaluateAffordabilityRequest request = EvaluateAffordabilityRequest.builder()
                .dossierId("dos-1")
                .eligibleNetIncome(new BigDecimal("26000000.00"))
                .declaredLivingExpenses(new BigDecimal("8000000.00"))
                .floorLivingExpenses(new BigDecimal("5000000.00"))
                .proposedLoanAmount(new BigDecimal("120000000.00"))
                .proposedLoanTenorMonths(24)
                .proposedInterestRate(new BigDecimal("10.00"))
                .calculatedBy("maker01")
                .build();

        AffordabilitySnapshotResponse response = financialService.evaluate(request);

        assertEquals(3L, response.getDossierVersion());
        assertEquals(2, response.getMonthlyBreakdown().size());
        assertNotNull(response.getWorstMonth());
        assertEquals("2026-11", response.getWorstMonth().getMonth());
        assertEquals(1, response.getRepaymentSchedules().size());
    }
}
