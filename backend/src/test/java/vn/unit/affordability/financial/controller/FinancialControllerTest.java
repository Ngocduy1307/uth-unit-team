package vn.unit.affordability.financial.controller;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.unit.affordability.financial.dto.AffordabilitySnapshotResponse;
import vn.unit.affordability.financial.dto.MonthlyAffordabilityBreakdownDto;
import vn.unit.affordability.financial.service.FinancialService;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;

import java.math.BigDecimal;
import java.util.List;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class FinancialControllerTest {

    @Mock
    private FinancialService financialService;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new FinancialController(financialService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /snapshots/latest returns dossierVersion, monthlyBreakdown, worstMonth, and schedules")
    void shouldReturnLatestSnapshotWithMonthlyBreakdown() throws Exception {
        MonthlyAffordabilityBreakdownDto worst = MonthlyAffordabilityBreakdownDto.builder()
                .month("2026-11")
                .eligibleIncome(new BigDecimal("22000000.00"))
                .totalExpenses(new BigDecimal("8000000.00"))
                .totalDebtPayments(new BigDecimal("7000000.00"))
                .dti(new BigDecimal("0.3182"))
                .residual(new BigDecimal("7000000.00"))
                .build();

        AffordabilitySnapshotResponse snapshot = AffordabilitySnapshotResponse.builder()
                .id("snap-1")
                .dossierId("dos-1")
                .snapshotVersion(1)
                .dossierVersion(2L)
                .policyStatus("PASS")
                .monthlyBreakdown(List.of(worst))
                .worstMonth(worst)
                .repaymentSchedules(List.of())
                .build();

        when(financialService.getLatestSnapshot("dos-1")).thenReturn(snapshot);

        mockMvc.perform(get("/api/v1/dossiers/dos-1/snapshots/latest"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.dossierVersion").value(2))
                .andExpect(jsonPath("$.data.worstMonth.month").value("2026-11"))
                .andExpect(jsonPath("$.data.monthlyBreakdown[0].residual").value(7000000.00));
    }
}
