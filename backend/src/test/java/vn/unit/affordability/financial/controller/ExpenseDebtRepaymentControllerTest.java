package vn.unit.affordability.financial.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.unit.affordability.financial.dto.DebtRecordRequest;
import vn.unit.affordability.financial.dto.DebtRecordResponse;
import vn.unit.affordability.financial.dto.ExpenseRequest;
import vn.unit.affordability.financial.dto.ExpenseResponse;
import vn.unit.affordability.financial.dto.ObligationsSummaryResponse;
import vn.unit.affordability.financial.dto.PayrollDeductionRequest;
import vn.unit.affordability.financial.dto.PayrollDeductionResponse;
import vn.unit.affordability.financial.dto.RepaymentScheduleRequest;
import vn.unit.affordability.financial.dto.RepaymentScheduleResponse;
import vn.unit.affordability.financial.service.ExpenseDebtRepaymentService;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class ExpenseDebtRepaymentControllerTest {

    @Mock
    private ExpenseDebtRepaymentService service;

    private MockMvc mockMvc;
    private ObjectMapper objectMapper;

    @BeforeEach
    void setUp() {
        objectMapper = new ObjectMapper();
        objectMapper.registerModule(new JavaTimeModule());
        mockMvc = MockMvcBuilders.standaloneSetup(new ExpenseDebtRepaymentController(service))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("Expense, Debt, Schedule, and Deduction POST endpoints allow MAKER (201) and forbid CHECKER (403)")
    void shouldEnforceRbacAcrossCreateAndDeleteEndpoints() throws Exception {
        ExpenseRequest expReq = ExpenseRequest.builder()
                .category("LIVING")
                .amount(new BigDecimal("5000000"))
                .frequency("MONTHLY")
                .reason("Initial living expense")
                .build();

        ExpenseResponse expRes = ExpenseResponse.builder()
                .id("exp-1")
                .dossierId("dos-1")
                .category("LIVING")
                .monthlyEquivalent(new BigDecimal("5000000.00"))
                .build();

        when(service.createExpense(eq("dos-1"), any(), eq("idem-1"), eq("maker01"), eq("MAKER"), any()))
                .thenReturn(expRes);

        mockMvc.perform(post("/api/v1/dossiers/dos-1/expenses")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .header("Idempotency-Key", "idem-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(expReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.id").value("exp-1"));

        mockMvc.perform(post("/api/v1/dossiers/dos-1/expenses")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(expReq)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        mockMvc.perform(delete("/api/v1/dossiers/dos-1/debts/debt-1")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        DebtRecordRequest debtReq = DebtRecordRequest.builder()
                .lenderName("VCB")
                .debtType("PERSONAL_LOAN")
                .outstandingBalance(new BigDecimal("100000000"))
                .monthlyPayment(new BigDecimal("3500000"))
                .remainingMonths(24)
                .reason("Existing VCB loan")
                .build();
        when(service.createDebt(eq("dos-1"), any(), any(), eq("maker01"), eq("MAKER"), any()))
                .thenReturn(DebtRecordResponse.builder().id("debt-1").debtType("PERSONAL_LOAN").build());

        mockMvc.perform(post("/api/v1/dossiers/dos-1/debts")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(debtReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.id").value("debt-1"));

        RepaymentScheduleRequest schReq = RepaymentScheduleRequest.builder()
                .installmentNumber(1)
                .dueDate(LocalDate.of(2026, 12, 25))
                .totalDue(new BigDecimal("3500000"))
                .build();
        when(service.addRepaymentSchedule(eq("dos-1"), eq("debt-1"), any(), eq("maker01"), eq("MAKER"), any()))
                .thenReturn(RepaymentScheduleResponse.builder().id("sch-1").installmentNumber(1).build());

        mockMvc.perform(post("/api/v1/dossiers/dos-1/debts/debt-1/repayment-schedules")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(schReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.installmentNumber").value(1));

        ExpenseRequest missingReasonReq = ExpenseRequest.builder()
                .category("LIVING")
                .amount(new BigDecimal("5000000"))
                .frequency("MONTHLY")
                .build();

        mockMvc.perform(post("/api/v1/dossiers/dos-1/expenses")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(missingReasonReq)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

        PayrollDeductionRequest dedReq = PayrollDeductionRequest.builder()
                .deductionType("TAX")
                .amount(new BigDecimal("1200000"))
                .payPeriod("2026-11")
                .build();
        when(service.createPayrollDeduction(eq("dos-1"), any(), any(), eq("maker01"), eq("MAKER"), any()))
                .thenReturn(PayrollDeductionResponse.builder().id("ded-1").deductionType("TAX").build());

        mockMvc.perform(post("/api/v1/dossiers/dos-1/payroll-deductions")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dedReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.id").value("ded-1"));
    }

    @Test
    @DisplayName("GET /obligations/summary allows CHECKER and returns 404 or 400 or 409 appropriately")
    void shouldHandleSummaryValidation404And409() throws Exception {
        ObligationsSummaryResponse summary = ObligationsSummaryResponse.builder()
                .dossierId("dos-1")
                .dossierVersion(1L)
                .totalMonthlyExpenses(new BigDecimal("5000000.00"))
                .totalMonthlyDebtPayments(new BigDecimal("3500000.00"))
                .totalPayrollDeductions(new BigDecimal("1200000.00"))
                .totalMonthlyObligations(new BigDecimal("9700000.00"))
                .expenses(List.of())
                .debts(List.of())
                .payrollDeductions(List.of())
                .repaymentSchedules(List.of())
                .build();

        when(service.getObligationsSummary("dos-1", "CHECKER", null)).thenReturn(summary);

        mockMvc.perform(get("/api/v1/dossiers/dos-1/obligations/summary")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalMonthlyObligations").value(9700000.00));

        ExpenseRequest invalidExpense = ExpenseRequest.builder()
                .category("")
                .amount(BigDecimal.ZERO)
                .build();

        mockMvc.perform(post("/api/v1/dossiers/dos-1/expenses")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(invalidExpense)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

        when(service.getObligationsSummary("missing", "MAKER", null))
                .thenThrow(new ResourceNotFoundException("Dossier not found: missing"));
        mockMvc.perform(get("/api/v1/dossiers/missing/obligations/summary")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));

        DebtRecordRequest staleDebt = DebtRecordRequest.builder()
                .lenderName("VCB")
                .debtType("MORTGAGE")
                .outstandingBalance(new BigDecimal("100000000"))
                .monthlyPayment(new BigDecimal("5000000"))
                .remainingMonths(12)
                .expectedDossierVersion(0L)
                .reason("Stale version test")
                .build();
        when(service.createDebt(eq("dos-1"), any(), any(), eq("maker01"), eq("MAKER"), any()))
                .thenThrow(new ObjectOptimisticLockingFailureException("Dossier", "dos-1"));
        mockMvc.perform(post("/api/v1/dossiers/dos-1/debts")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(staleDebt)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"));
    }
}
