package vn.unit.affordability.financial.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.financial.dto.DebtRecordRequest;
import vn.unit.affordability.financial.dto.DebtRecordResponse;
import vn.unit.affordability.financial.dto.ExpenseRequest;
import vn.unit.affordability.financial.dto.ExpenseResponse;
import vn.unit.affordability.financial.dto.ObligationsSummaryResponse;
import vn.unit.affordability.financial.dto.PayrollDeductionRequest;
import vn.unit.affordability.financial.dto.PayrollDeductionResponse;
import vn.unit.affordability.financial.dto.RepaymentScheduleRequest;
import vn.unit.affordability.financial.model.DebtRecord;
import vn.unit.affordability.financial.model.Expense;
import vn.unit.affordability.financial.model.PayrollDeduction;
import vn.unit.affordability.financial.model.RepaymentSchedule;
import vn.unit.affordability.financial.repository.DebtRecordRepository;
import vn.unit.affordability.financial.repository.ExpenseRepository;
import vn.unit.affordability.financial.repository.PayrollDeductionRepository;
import vn.unit.affordability.financial.repository.PayrollRecordRepository;
import vn.unit.affordability.financial.repository.RepaymentScheduleRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ExpenseDebtRepaymentServiceTest {

    @Mock
    private DossierRepository dossierRepository;

    @Mock
    private ExpenseRepository expenseRepository;

    @Mock
    private DebtRecordRepository debtRecordRepository;

    @Mock
    private PayrollDeductionRepository payrollDeductionRepository;

    @Mock
    private PayrollRecordRepository payrollRecordRepository;

    @Mock
    private RepaymentScheduleRepository repaymentScheduleRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    @InjectMocks
    private ExpenseDebtRepaymentService service;

    @Test
    @DisplayName("Creates expense with monthly equivalent and returns existing record for duplicate Idempotency-Key")
    void shouldCreateExpenseAndHonorIdempotencyKey() {
        Dossier dossier = Dossier.builder().id("dos-1").status("DRAFT").bankCode("VCB").version(2L).build();
        when(dossierRepository.findById("dos-1")).thenReturn(Optional.of(dossier));
        when(expenseRepository.findByIdempotencyKey("idem-exp-1")).thenReturn(Optional.empty());
        when(expenseRepository.save(any(Expense.class))).thenAnswer(inv -> inv.getArgument(0));
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        ExpenseRequest req = ExpenseRequest.builder()
                .category("HOUSING")
                .description("Annual apartment insurance")
                .amount(new BigDecimal("12000000"))
                .frequency("YEARLY")
                .expectedDossierVersion(2L)
                .reason("Annual housing insurance")
                .build();

        ExpenseResponse first = service.createExpense("dos-1", req, "idem-exp-1", "maker01", "MAKER", "VCB");
        assertEquals(new BigDecimal("1000000.00"), first.getMonthlyEquivalent());
        assertEquals(2L, first.getDossierVersion());

        Expense persisted = Expense.builder()
                .id(first.getId())
                .dossierId("dos-1")
                .dossierVersion(2L)
                .category("HOUSING")
                .amount(new BigDecimal("12000000.00"))
                .frequency("YEARLY")
                .monthlyEquivalent(new BigDecimal("1000000.00"))
                .idempotencyKey("idem-exp-1")
                .build();
        when(expenseRepository.findByIdempotencyKey("idem-exp-1")).thenReturn(Optional.of(persisted));

        ExpenseResponse replay = service.createExpense("dos-1", req, "idem-exp-1", "maker01", "MAKER", "VCB");
        assertEquals(first.getId(), replay.getId());
        verify(expenseRepository, times(1)).save(any(Expense.class));
    }

    @Test
    @DisplayName("Creates debt, adds repayment schedules, and aggregates obligations summary excluding PAID_OFF debts")
    void shouldComputeObligationsSummaryCorrectly() {
        Dossier dossier = Dossier.builder().id("dos-2").status("DRAFT").bankCode("MANUAL").version(1L).build();
        when(dossierRepository.findById("dos-2")).thenReturn(Optional.of(dossier));

        when(expenseRepository.findByDossierIdOrderByCreatedAtAsc("dos-2")).thenReturn(List.of(
                Expense.builder()
                        .id("exp-1")
                        .dossierId("dos-2")
                        .category("LIVING")
                        .amount(new BigDecimal("6000000.00"))
                        .frequency("MONTHLY")
                        .monthlyEquivalent(new BigDecimal("6000000.00"))
                        .build()
        ));
        when(debtRecordRepository.findByDossierIdOrderByCreatedAtAsc("dos-2")).thenReturn(List.of(
                DebtRecord.builder()
                        .id("debt-active")
                        .dossierId("dos-2")
                        .lenderName("VCB")
                        .debtType("AUTO_LOAN")
                        .outstandingBalance(new BigDecimal("200000000.00"))
                        .monthlyPayment(new BigDecimal("5000000.00"))
                        .remainingMonths(36)
                        .status("ACTIVE")
                        .build(),
                DebtRecord.builder()
                        .id("debt-paid")
                        .dossierId("dos-2")
                        .lenderName("ACB")
                        .debtType("PERSONAL_LOAN")
                        .outstandingBalance(BigDecimal.ZERO)
                        .monthlyPayment(new BigDecimal("3000000.00"))
                        .remainingMonths(0)
                        .status("PAID_OFF")
                        .build()
        ));
        when(payrollDeductionRepository.findByDossierIdOrderByPayPeriodAscCreatedAtAsc("dos-2")).thenReturn(List.of(
                PayrollDeduction.builder()
                        .id("ded-1")
                        .dossierId("dos-2")
                        .deductionType("TAX")
                        .amount(new BigDecimal("1500000.00"))
                        .payPeriod("2026-11")
                        .build()
        ));
        when(repaymentScheduleRepository.findByDossierIdOrderByDueDateAscInstallmentNumberAsc("dos-2"))
                .thenReturn(List.of(
                        RepaymentSchedule.builder()
                                .id("sch-1")
                                .debtRecordId("debt-active")
                                .dossierId("dos-2")
                                .installmentNumber(1)
                                .dueDate(LocalDate.of(2026, 12, 15))
                                .totalDue(new BigDecimal("5000000.00"))
                                .status("UPCOMING")
                                .build()
                ));

        ObligationsSummaryResponse summary = service.getObligationsSummary("dos-2", "CHECKER", null);
        assertEquals(new BigDecimal("6000000.00"), summary.getTotalMonthlyExpenses());
        assertEquals(new BigDecimal("5000000.00"), summary.getTotalMonthlyDebtPayments());
        assertEquals(new BigDecimal("1500000.00"), summary.getTotalPayrollDeductions());
        assertEquals(new BigDecimal("12500000.00"), summary.getTotalMonthlyObligations());
        assertEquals(1, summary.getRepaymentSchedules().size());
    }

    @Test
    @DisplayName("Enforces optimistic locking version, status lock, cross-bank access, and duplicate installment checks")
    void shouldEnforceLocksAndConflictValidation() {
        Dossier dossier = Dossier.builder().id("dos-3").status("DRAFT").bankCode("VCB").version(3L).build();
        when(dossierRepository.findById("dos-3")).thenReturn(Optional.of(dossier));

        assertThrows(ForbiddenOperationException.class,
                () -> service.getExpenses("dos-3", "MAKER", "TCB"));

        DebtRecordRequest staleReq = DebtRecordRequest.builder()
                .lenderName("VCB")
                .debtType("MORTGAGE")
                .outstandingBalance(new BigDecimal("500000000"))
                .monthlyPayment(new BigDecimal("8000000"))
                .remainingMonths(60)
                .expectedDossierVersion(1L)
                .build();
        assertThrows(ObjectOptimisticLockingFailureException.class,
                () -> service.createDebt("dos-3", staleReq, null, "maker01", "MAKER", "VCB"));

        DebtRecord existingDebt = DebtRecord.builder().id("debt-1").dossierId("dos-3").build();
        when(debtRecordRepository.findByIdAndDossierId("debt-1", "dos-3")).thenReturn(Optional.of(existingDebt));
        when(repaymentScheduleRepository.findByDebtRecordIdAndInstallmentNumber("debt-1", 1))
                .thenReturn(Optional.of(RepaymentSchedule.builder().id("s-1").build()));

        RepaymentScheduleRequest dupSchedule = RepaymentScheduleRequest.builder()
                .installmentNumber(1)
                .dueDate(LocalDate.of(2026, 12, 20))
                .totalDue(new BigDecimal("8000000"))
                .build();
        assertThrows(BusinessValidationException.class,
                () -> service.addRepaymentSchedule("dos-3", "debt-1", dupSchedule, "maker01", "MAKER", "VCB"));

        dossier.setStatus("PENDING_APPROVAL");
        PayrollDeductionRequest dedReq = PayrollDeductionRequest.builder()
                .deductionType("TAX")
                .amount(new BigDecimal("1000000"))
                .payPeriod("2026-11")
                .build();
        assertThrows(BusinessValidationException.class,
                () -> service.createPayrollDeduction("dos-3", dedReq, null, "maker01", "MAKER", "VCB"));

        when(dossierRepository.findById("missing")).thenReturn(Optional.empty());
        assertThrows(ResourceNotFoundException.class,
                () -> service.getObligationsSummary("missing", "MAKER", null));
    }
}
